/**
 * RetroDebugger live backend (spec D3 "RetroDebuggerBackend") over its WebSocket server
 * (`ws://127.0.0.1:3563/stream`). Protocol checked live against RetroDebugger 1.0.0 (spike S2):
 *
 * - Requests: `{fn, params, token}`; replies echo the token. Binary payloads are framed as
 *   JSON + NUL + bytes, both ways. Errors: status 500 with `result.error`.
 * - Events (after `server/events/subscribe`): `breakpoint {type: addr|data|rasterLine, …}`,
 *   `emulation.paused`, `emulation.continued`. Every event arrives twice: deduped here.
 * - Steps reply before the CPU has moved: wait for the cycle counter to change.
 * - No step-out and no conditions: step-out is emulated from the stack.
 * - Breakpoints are removed by address (not id); our own ids stay stable across toggles.
 */
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { callStackFromStack } from '../c64/opcodes';
import type { BackendCapabilities, BackendEvents, DebugBackend, PngFrame } from '../debug/backend';
import { CpOp, type CheckpointSpec } from '../vice/protocol';
import type { Registers, StopInfo } from '../vice/session';

interface Reply {
  readonly result?: Record<string, unknown>;
  readonly binary?: Buffer;
}

export class RetroDebuggerError extends Error {}

/** One WebSocket connection: token-matched requests and deduplicated events. */
export class RetroDebuggerClient extends EventEmitter<{ event: [Record<string, unknown>]; close: [] }> {
  private next = 1;
  private readonly waiting = new Map<
    string,
    { ok: (r: Reply) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }
  >();
  private lastEvent = { text: '', at: 0 };
  private closed = false;

  private constructor(private readonly ws: WebSocket) {
    super();
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (e: MessageEvent) => this.onMessage(e.data as string | ArrayBuffer);
    ws.onclose = () => this.shutdown();
    ws.onerror = () => this.shutdown();
  }

  static async connect(url = 'ws://127.0.0.1:3563/stream', timeoutMs = 20_000): Promise<RetroDebuggerClient> {
    const deadline = Date.now() + timeoutMs;
    let lastError = '';
    for (let delay = 100; Date.now() < deadline; delay = Math.min(delay * 2, 500)) {
      try {
        const ws = new WebSocket(url);
        await new Promise<void>((ok, fail) => {
          ws.onopen = () => ok();
          ws.onerror = () => fail(new Error('connection refused'));
        });
        return new RetroDebuggerClient(ws);
      } catch (e) {
        lastError = (e as Error).message;
        await new Promise((r) => setTimeout(r, delay));
      }
    }
    throw new RetroDebuggerError(`Could not connect to RetroDebugger at ${url}: ${lastError}`);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private onMessage(data: string | ArrayBuffer): void {
    let text: string;
    let binary: Buffer | undefined;
    if (typeof data === 'string') text = data;
    else {
      const buf = Buffer.from(data);
      const nul = buf.indexOf(0);
      text = (nul >= 0 ? buf.subarray(0, nul) : buf).toString('utf8');
      if (nul >= 0) binary = buf.subarray(nul + 1);
    }
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof msg.event === 'string') {
      const now = Date.now();
      if (text === this.lastEvent.text && now - this.lastEvent.at < 200) return; // RD sends each event twice
      this.lastEvent = { text, at: now };
      this.emit('event', msg);
      return;
    }
    const token = msg.token as string | undefined;
    const w = token ? this.waiting.get(token) : undefined;
    if (!w || !token) return;
    clearTimeout(w.timer);
    this.waiting.delete(token);
    const result = msg.result as Record<string, unknown> | undefined;
    if (msg.status !== 200) {
      w.fail(
        new RetroDebuggerError(`RetroDebugger: ${String(result?.error ?? `status ${String(msg.status)}`)}`),
      );
      return;
    }
    w.ok({ ...(result ? { result } : {}), ...(binary ? { binary } : {}) });
  }

  call(
    fn: string,
    params?: Record<string, unknown>,
    payload?: Uint8Array,
    timeoutMs = 5_000,
  ): Promise<Reply> {
    if (this.closed) return Promise.reject(new RetroDebuggerError('RetroDebugger connection is closed'));
    const token = `rk${this.next++}`;
    const json = JSON.stringify({ fn, token, ...(params ? { params } : {}) });
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.waiting.delete(token);
        fail(new RetroDebuggerError(`RetroDebugger did not answer ${fn} within ${timeoutMs} ms`));
      }, timeoutMs);
      this.waiting.set(token, { ok, fail, timer });
      this.ws.send(payload ? Buffer.concat([Buffer.from(`${json}\0`), payload]) : json);
    });
  }

  private shutdown(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [, w] of this.waiting) {
      clearTimeout(w.timer);
      w.fail(new RetroDebuggerError('RetroDebugger closed the connection'));
    }
    this.waiting.clear();
    this.emit('close');
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
    this.shutdown();
  }
}

type Bp =
  | { kind: 'exec'; addr: number; temporary: boolean; enabled: boolean }
  | { kind: 'data'; addr: number; access: 'read' | 'write'; enabled: boolean }
  | { kind: 'raster'; line: number; enabled: boolean };

export class RetroDebuggerSession extends EventEmitter<BackendEvents> implements DebugBackend {
  readonly kind = 'retrodebugger' as const;
  readonly capabilities: BackendCapabilities = {
    conditions: false,
    rasterBreakpoints: 'native',
    registerWrite: 'pc',
  };
  private running = true;
  private readonly bps = new Map<number, Bp>();
  private nextId = 1;
  private waiters: ((s: StopInfo) => void)[] = [];
  private unclaimed: StopInfo | undefined;
  /** Stops we cause ourselves (pause, steps) are reported by the call, not as events. */
  private driving = 0;

  private constructor(readonly client: RetroDebuggerClient) {
    super();
    client.on('event', (e) => void this.onEvent(e));
    client.on('close', () => this.emit('closed'));
  }

  static async connect(opts: { url?: string; timeoutMs?: number } = {}): Promise<RetroDebuggerSession> {
    const client = await RetroDebuggerClient.connect(opts.url, opts.timeoutMs);
    const s = new RetroDebuggerSession(client);
    for (const event of ['breakpoint', 'emulation.paused', 'emulation.continued']) {
      await client.call('server/events/subscribe', { event });
    }
    const state = (await client.call('c64/state')).result ?? {};
    s.running = state.isPaused !== true;
    return s;
  }

  get isRunning(): boolean {
    return this.running;
  }

  // ── events ──────────────────────────────────────────────────────────────────────────

  private async onEvent(e: Record<string, unknown>): Promise<void> {
    if (e.event === 'emulation.continued') {
      this.running = true;
      if (!this.driving) this.emit('resumed', 0);
      return;
    }
    if (e.event === 'emulation.paused') {
      if (this.driving || !this.running) return; // ours, or after a breakpoint event
      this.running = false;
      this.deliver({ pc: await this.pc(), reason: 'pause' });
      return;
    }
    if (e.event !== 'breakpoint') return;
    this.running = false;
    const pc = await this.pausedPc();
    const id = this.idFor(e);
    const bp = id !== undefined ? this.bps.get(id) : undefined;
    if (bp?.kind === 'exec' && bp.temporary) {
      this.bps.delete(id!);
      await this.client.call('c64/cpu/breakpoint/remove', { addr: bp.addr }).catch(() => undefined);
    }
    const op = bp?.kind === 'data' ? (bp.access === 'read' ? CpOp.load : CpOp.store) : CpOp.exec;
    this.deliver({
      pc,
      reason: 'breakpoint',
      ...(id !== undefined
        ? {
            checkpoint: {
              id,
              hit: true,
              start: bp?.kind === 'raster' ? 0 : (bp?.addr ?? pc),
              end: bp?.kind === 'raster' ? 0xffff : (bp?.addr ?? pc),
              stop: true,
              enabled: true,
              op,
              temporary: false,
              hitCount: 0,
              ignoreCount: 0,
              hasCondition: false,
              memspace: 0,
            },
          }
        : {}),
    });
  }

  private idFor(e: Record<string, unknown>): number | undefined {
    for (const [id, bp] of this.bps) {
      if (e.type === 'rasterLine' && bp.kind === 'raster' && bp.line === e.rasterLine) return id;
      if (e.type === 'addr' && bp.kind === 'exec' && bp.addr === e.addr) return id;
      if (e.type === 'data' && bp.kind === 'data' && bp.addr === e.addr) return id;
    }
    return undefined;
  }

  private deliver(s: StopInfo): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w(s);
    if (!waiters.length) this.unclaimed = s;
    if (!this.driving) this.emit('stopped', s);
  }

  waitForStop(timeoutMs = 10_000): Promise<StopInfo> {
    if (this.unclaimed) {
      const s = this.unclaimed;
      this.unclaimed = undefined;
      return Promise.resolve(s);
    }
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        fail(new RetroDebuggerError(`RetroDebugger did not stop within ${timeoutMs} ms`));
      }, timeoutMs);
      const waiter = (s: StopInfo): void => {
        clearTimeout(timer);
        this.unclaimed = undefined;
        ok(s);
      };
      this.waiters.push(waiter);
    });
  }

  // ── state ───────────────────────────────────────────────────────────────────────────

  /**
   * CPU registers. Right after a stop, c64/cpu/status can still return the previous values for
   * a moment while c64/state already has the new PC: when paused, wait until they agree.
   */
  private async status(): Promise<Record<string, number>> {
    const read = async (): Promise<Record<string, number>> =>
      ((await this.client.call('c64/cpu/status')).result ?? {}) as Record<string, number>;
    let st = await read();
    const state = (await this.client.call('c64/state')).result ?? {};
    if (state.isPaused !== true) return st;
    for (let i = 0; i < 50 && st.pc !== Number(state.cpuPC); i++) {
      await new Promise((r) => setTimeout(r, 10));
      st = await read();
    }
    return st;
  }

  private async pc(): Promise<number> {
    return (await this.status()).pc ?? 0;
  }

  /**
   * PC once the emulator really is paused: the breakpoint event arrives before the CPU state
   * is updated (an immediate cpu/status still shows the previous PC).
   */
  private async pausedPc(): Promise<number> {
    for (let i = 0; i < 50; i++) {
      const state = (await this.client.call('c64/state')).result ?? {};
      if (state.isPaused === true) return Number(state.cpuPC ?? 0);
      await new Promise((r) => setTimeout(r, 10));
    }
    return this.pc();
  }

  async cycles(): Promise<number> {
    return Number((await this.client.call('c64/cpu/counters/read')).result?.cycle ?? 0);
  }

  async readRegisters(): Promise<Registers> {
    const s = await this.status();
    return {
      PC: s.pc ?? 0,
      A: s.a ?? 0,
      X: s.x ?? 0,
      Y: s.y ?? 0,
      SP: s.sp ?? 0,
      FL: s.p ?? 0,
      '00': 0x2f,
      '01': s.memory0001 ?? 0x37,
      LIN: s.rasterY ?? 0,
      CYC: s.rasterCycle ?? 0,
    };
  }

  async writeRegister(name: string, value: number): Promise<void> {
    if (name.toUpperCase() !== 'PC') {
      throw new RetroDebuggerError(
        'RetroDebugger can only change PC from outside; use VICE to change other registers.',
      );
    }
    await this.client.call('c64/cpu/makejmp', { address: value & 0xffff });
  }

  async readMemory(address: number, length: number, bank?: string): Promise<Buffer> {
    if (length <= 0) return Buffer.alloc(0);
    const size = Math.min(length, 0x10000 - address);
    const fn = bank === 'ram' ? 'c64/ram/readBlock' : 'c64/cpu/memory/readBlock';
    const r = await this.client.call(fn, { address, size }, undefined, 10_000);
    return r.binary ?? Buffer.alloc(0);
  }

  async writeMemory(address: number, data: Uint8Array, bank?: string): Promise<void> {
    const fn = bank === 'ram' ? 'c64/ram/writeBlock' : 'c64/cpu/memory/writeBlock';
    await this.client.call(fn, { address }, data);
  }

  async display(): Promise<PngFrame> {
    const r = await this.client.call('c64/screen/snapshot', undefined, undefined, 10_000);
    if (!r.binary) throw new RetroDebuggerError('RetroDebugger sent no screen image');
    return { png: r.binary, width: Number(r.result?.width ?? 0), height: Number(r.result?.height ?? 0) };
  }

  // ── breakpoints ─────────────────────────────────────────────────────────────────────

  private async add(bp: Bp): Promise<void> {
    if (bp.kind === 'exec') await this.client.call('c64/cpu/breakpoint/add', { addr: bp.addr });
    else if (bp.kind === 'raster') await this.client.call('c64/vic/breakpoint/add', { rasterLine: bp.line });
    else {
      // Any value: ">= 0" is always true.
      await this.client.call('c64/cpu/memory/breakpoint/add', {
        addr: bp.addr,
        access: bp.access,
        comparison: '>=',
        value: 0,
      });
    }
  }

  private async remove(bp: Bp): Promise<void> {
    if (bp.kind === 'exec') await this.client.call('c64/cpu/breakpoint/remove', { addr: bp.addr });
    else if (bp.kind === 'raster')
      await this.client.call('c64/vic/breakpoint/remove', { rasterLine: bp.line });
    else await this.client.call('c64/cpu/memory/breakpoint/remove', { addr: bp.addr });
  }

  async setCheckpoint(cp: CheckpointSpec, condition?: string): Promise<{ id: number }> {
    if (condition)
      throw new RetroDebuggerError('RetroDebugger breakpoints cannot have conditions (VICE can).');
    if (cp.end !== undefined && cp.end !== cp.start && cp.op & CpOp.exec) {
      throw new RetroDebuggerError('RetroDebugger breakpoints are single addresses.');
    }
    const bp: Bp =
      cp.op & CpOp.exec
        ? { kind: 'exec', addr: cp.start, temporary: cp.temporary === true, enabled: true }
        : { kind: 'data', addr: cp.start, access: cp.op & CpOp.store ? 'write' : 'read', enabled: true };
    await this.add(bp);
    const id = this.nextId++;
    this.bps.set(id, bp);
    return { id };
  }

  async setRasterBreakpoint(line: number): Promise<{ id: number }> {
    const bp: Bp = { kind: 'raster', line, enabled: true };
    await this.add(bp);
    const id = this.nextId++;
    this.bps.set(id, bp);
    return { id };
  }

  async deleteCheckpoint(id: number): Promise<void> {
    const bp = this.bps.get(id);
    if (!bp) throw new RetroDebuggerError(`no breakpoint ${id}`);
    this.bps.delete(id);
    if (bp.enabled) await this.remove(bp);
  }

  async toggleCheckpoint(id: number, enabled: boolean): Promise<void> {
    const bp = this.bps.get(id);
    if (!bp || bp.enabled === enabled) return;
    if (enabled) await this.add(bp);
    else await this.remove(bp);
    bp.enabled = enabled;
  }

  // ── execution ───────────────────────────────────────────────────────────────────────

  async pause(): Promise<StopInfo> {
    this.driving++;
    try {
      if (this.running) await this.client.call('c64/pause');
      this.running = false;
      this.unclaimed = undefined;
      return { pc: await this.pc(), reason: 'pause' };
    } finally {
      this.driving--;
    }
  }

  async resume(): Promise<void> {
    this.unclaimed = undefined;
    this.running = true;
    await this.client.call('c64/continue');
  }

  /** Runs a step endpoint and waits until the CPU has really moved (the reply comes first). */
  private async step(fn: string, timeoutMs = 10_000): Promise<StopInfo> {
    if (this.running) throw new RetroDebuggerError('Pause before stepping');
    this.driving++;
    try {
      const before = Number((await this.client.call('c64/cpu/counters/read')).result?.cycle ?? 0);
      await this.client.call(fn);
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const cycle = Number((await this.client.call('c64/cpu/counters/read')).result?.cycle ?? 0);
        const state = (await this.client.call('c64/state')).result ?? {};
        if (cycle !== before && state.isPaused === true) break;
        if (Date.now() > deadline)
          throw new RetroDebuggerError(`${fn} did not finish within ${timeoutMs} ms`);
        await new Promise((r) => setTimeout(r, 10));
      }
      this.running = false;
      this.unclaimed = undefined;
      return { pc: await this.pc(), reason: 'step' };
    } finally {
      this.driving--;
    }
  }

  stepInstruction(): Promise<StopInfo> {
    return this.step('c64/step/instruction');
  }

  stepOver(): Promise<StopInfo> {
    return this.step('c64/step/subroutine');
  }

  /** Emulated: a temporary breakpoint after the JSR that called this routine, then continue. */
  async stepOut(): Promise<StopInfo> {
    if (this.running) throw new RetroDebuggerError('Pause before stepping');
    const regs = await this.readRegisters();
    const stack = await this.readMemory(0x0100, 0x100);
    const code = await this.readMemory(0, 0x10000);
    const read = (a: number): number => (a >= 0x100 && a <= 0x1ff ? (stack[a - 0x100] ?? 0) : (code[a] ?? 0));
    const caller = callStackFromStack(regs.SP ?? 0xff, read)[0];
    if (caller === undefined)
      throw new RetroDebuggerError('Not inside a subroutine (no return address on the stack).');
    const target = (caller + 3) & 0xffff;
    const existing = [...this.bps.values()].some((b) => b.kind === 'exec' && b.addr === target);
    const { id } = await this.setCheckpoint({ start: target, op: CpOp.exec, temporary: !existing });
    const stop = this.waitForStop(30_000);
    this.driving++;
    try {
      await this.resume();
      const s = await stop;
      return s.pc === target ? { pc: s.pc, reason: 'step' } : s;
    } finally {
      this.driving--;
      if (!existing && this.bps.has(id)) await this.deleteCheckpoint(id).catch(() => undefined);
    }
  }

  /**
   * Loads and runs a program without `load`: RetroDebugger's `load` clears all breakpoints and
   * runs at once. Instead (like VICE's inject autostart): wait for READY, pause, write the bytes,
   * set BASIC's end pointers, and type RUN into the keyboard buffer. Breakpoints stay.
   */
  async autostart(prg: string): Promise<void> {
    const bytes = await readFile(prg);
    if (bytes.length < 3) throw new RetroDebuggerError(`${prg} is empty`);
    const load = bytes[0]! | (bytes[1]! << 8);
    const data = bytes.subarray(2);
    // Boot to READY first: about two seconds of emulated time from a reset.
    for (let i = 0; i < 100; i++) {
      const frame = Number((await this.client.call('c64/cpu/counters/read')).result?.frame ?? 0);
      if (frame >= 150) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const wasRunning = this.running;
    if (wasRunning) await this.pause();
    // RetroDebugger restores its own saved breakpoints a few frames into start-up, replacing
    // any set before: set ours again now.
    for (const bp of this.bps.values()) if (bp.enabled) await this.add(bp);
    await this.writeMemory(load, data, 'ram');
    const end = (load + data.length) & 0xffff;
    if (load === 0x0801) {
      // VARTAB / ARYTAB / STREND = end of program, so RUN sees it; then "RUN" + RETURN.
      const lo = end & 0xff;
      const hi = end >> 8;
      await this.writeMemory(0x2d, Uint8Array.from([lo, hi, lo, hi, lo, hi]), 'ram');
      await this.writeMemory(0x0277, Uint8Array.from([0x52, 0x55, 0x4e, 0x0d]), 'ram');
      await this.writeMemory(0xc6, Uint8Array.from([4]), 'ram');
    } else {
      await this.writeRegister('PC', load);
    }
    await this.resume();
  }

  async detach(): Promise<void> {
    for (const [id] of this.bps) await this.deleteCheckpoint(id).catch(() => undefined);
    if (!this.running) await this.resume().catch(() => undefined);
    this.client.close();
  }

  async quit(): Promise<void> {
    this.client.close();
  }
}
