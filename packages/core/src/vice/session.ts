/**
 * Debugger state on top of the VICE binary monitor (spec/01-architecture.md, ViceBackend).
 *
 * VICE rule that shapes everything here: **any command stops the machine** (it pushes a
 * registers event and a stopped event). So the session tracks running/stopped itself, and a
 * read while running is pause → read → resume with the stop hidden from listeners.
 *
 * Event order checked live on VICE 3.10 (research/03 §1):
 *   checkpoint hit: 63 resumed → 11 checkpoint → 31 registers → 62 stopped
 *   step / step out: ack → 63 → 31 → 62
 */
import { EventEmitter } from 'node:events';
import { OPCODES } from '../c64/opcodes';
import type { BackendCapabilities, DebugBackend } from '../debug/backend';
import { ViceMonitor, type ConnectOptions } from './monitor';
import {
  advanceBody,
  autostartBody,
  checkpointSetBody,
  checkpointToggleBody,
  Cmd,
  conditionSetBody,
  memoryGetBody,
  memorySetBody,
  parseBanksAvailable,
  parseCheckpoint,
  parseMemory,
  parsePc,
  parseRegisters,
  parseRegistersAvailable,
  parseViceInfo,
  parseDisplay,
  parsePalette,
  registersSetBody,
  u32Body,
  type BankInfo,
  type CheckpointInfo,
  type CheckpointSpec,
  type Frame,
  type MemSpace,
  type RegisterInfo,
  type ViceInfo,
} from './protocol';

export interface DisplayFrame {
  readonly width: number;
  readonly height: number;
  /** Where the 320 × 200 screen starts inside the frame. */
  readonly innerX: number;
  readonly innerY: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
  /** One palette index per pixel, row by row. */
  readonly pixels: Uint8Array;
  readonly palette: readonly (readonly [number, number, number])[];
}

export type StopReason = 'breakpoint' | 'step' | 'pause' | 'jam' | 'entry' | 'unknown';

export interface StopInfo {
  readonly pc: number;
  readonly reason: StopReason;
  /** Checkpoint that caused the stop, for reason 'breakpoint'. */
  readonly checkpoint?: CheckpointInfo;
}

/** Register values by VICE name: PC, A, X, Y, SP, FL, 00, 01, LIN, CYC (whatever VICE reports). */
export type Registers = Record<string, number>;

export interface ViceSessionEvents {
  stopped: [StopInfo];
  resumed: [number];
  closed: [];
}

export class ViceSession extends EventEmitter<ViceSessionEvents> implements DebugBackend {
  readonly kind = 'vice' as const;
  readonly capabilities: BackendCapabilities = {
    conditions: true,
    rasterBreakpoints: 'checkpoint',
    registerWrite: 'all',
  };
  private running = true;
  private lastCheckpoint: CheckpointInfo | undefined;
  private lastRegisters: Map<number, number> | undefined;
  private expected: StopReason | undefined;
  /** Stops we cause ourselves (to read state while running): not reported to listeners. */
  private silentStops = 0;
  private silentResumes = 0;
  private stopWaiters: ((s: StopInfo) => void)[] = [];
  private resumeWaiters: (() => void)[] = [];
  /** A reported stop nobody was waiting for yet (see waitForStop). */
  private unclaimedStop: StopInfo | undefined;
  private lock: Promise<unknown> = Promise.resolve();
  private registerInfo: RegisterInfo[] = [];
  private banks: BankInfo[] = [];
  /**
   * Checkpoints we delete ourselves on their first hit. VICE 3.10's own temporary checkpoints
   * race with exit: one hit before the exit is acknowledged gets resumed again by VICE.
   */
  private readonly temporaries = new Set<number>();

  private constructor(readonly monitor: ViceMonitor) {
    super();
    monitor.on('event', (f) => this.onEvent(f));
    monitor.on('close', () => this.emit('closed'));
  }

  /**
   * Connects to a VICE started with `-binarymonitor`. VICE is assumed running; the first
   * command stops it, so connect() reads the register layout and resumes unless `stayStopped`.
   */
  static async connect(opts: ConnectOptions & { stayStopped?: boolean }): Promise<ViceSession> {
    const session = new ViceSession(await ViceMonitor.connect(opts));
    await session.exclusive(() =>
      session.paused(async () => {
        const regs = await session.monitor.request(Cmd.registersAvailable, Buffer.from([0]));
        session.registerInfo = parseRegistersAvailable(regs.frame.body);
        session.banks = parseBanksAvailable((await session.monitor.request(Cmd.banksAvailable)).frame.body);
      }, opts.stayStopped),
    );
    return session;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get registerLayout(): readonly RegisterInfo[] {
    return this.registerInfo;
  }

  get bankNames(): readonly string[] {
    return this.banks.map((b) => b.name);
  }

  // ── events ────────────────────────────────────────────────────────────────────────────
  // State comes from the event stream only (62/61 stopped, 63 resumed): command acks and
  // events are not ordered relative to each other, but events are ordered among themselves.

  private onEvent(f: Frame): void {
    switch (f.type) {
      case Cmd.checkpointGet:
        this.lastCheckpoint = parseCheckpoint(f.body);
        break;
      case Cmd.registersGet:
        this.lastRegisters = parseRegisters(f.body);
        break;
      case Cmd.resumed: {
        this.running = true;
        const waiters = this.resumeWaiters;
        this.resumeWaiters = [];
        for (const w of waiters) w();
        if (this.silentResumes > 0) this.silentResumes--;
        else this.emit('resumed', parsePc(f.body));
        break;
      }
      case Cmd.jam:
      case Cmd.stopped: {
        this.running = false;
        const pc = parsePc(f.body);
        const checkpoint = this.lastCheckpoint;
        const hitBreakpoint = f.type === Cmd.stopped && !!checkpoint?.hit && checkpoint.stop;
        if (hitBreakpoint && checkpoint && this.temporaries.delete(checkpoint.id)) {
          const id = checkpoint.id;
          void this.exclusive(() => this.monitor.request(Cmd.checkpointDelete, u32Body(id))).catch(
            () => undefined,
          );
        }
        let reason: StopReason;
        if (f.type === Cmd.jam) reason = 'jam';
        else if (hitBreakpoint) reason = 'breakpoint';
        else reason = this.expected ?? 'unknown';
        this.lastCheckpoint = undefined;
        this.expected = undefined;
        const info: StopInfo = hitBreakpoint && checkpoint ? { pc, reason, checkpoint } : { pc, reason };
        // A breakpoint or a jam that races our own pause is still the user's stop.
        const silent = this.silentStops > 0 && reason !== 'breakpoint' && reason !== 'jam';
        if (this.silentStops > 0) this.silentStops--;
        if (reason === 'unknown' && !silent) {
          // With -jamaction 2 (monitor), VICE 3.10 reports a JAM as a plain stop (62), not 61:
          // look at the opcode under PC before telling anyone.
          void this.jamAt(pc).then((jam) => this.deliver(jam ? { pc, reason: 'jam' } : info, false));
        } else {
          this.deliver(info, silent);
        }
        break;
      }
      default:
        break;
    }
  }

  private deliver(info: StopInfo, silent: boolean): void {
    const waiters = this.stopWaiters;
    this.stopWaiters = [];
    for (const w of waiters) w(info);
    if (!silent) {
      if (!waiters.length) this.unclaimedStop = info;
      this.emit('stopped', info);
    }
  }

  /** Whether the instruction at `pc` is a KIL/JAM opcode (read without side effects). */
  private async jamAt(pc: number): Promise<boolean> {
    try {
      const r = await this.monitor.request(Cmd.memoryGet, memoryGetBody(pc, pc), 2_000);
      const op = parseMemory(r.frame.body)[0];
      return op !== undefined && OPCODES[op]?.mnemonic === 'JAM';
    } catch {
      return false;
    }
  }

  private waitFor<T>(list: 'stop' | 'resume', timeoutMs: number): Promise<T> {
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        if (list === 'stop') this.stopWaiters = this.stopWaiters.filter((w) => w !== waiter);
        else this.resumeWaiters = this.resumeWaiters.filter((w) => w !== waiter);
        fail(new Error(`VICE did not ${list === 'stop' ? 'stop' : 'resume'} within ${timeoutMs} ms`));
      }, timeoutMs);
      const waiter = (v?: unknown): void => {
        clearTimeout(timer);
        ok(v as T);
      };
      if (list === 'stop') this.stopWaiters.push(waiter);
      else this.resumeWaiters.push(waiter);
    });
  }

  /** One operation at a time: VICE must never see a command while an exit is in flight. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  /** Sends exit and waits for VICE to really leave the monitor (the ack comes ~1 ms early). */
  private async doResume(silent = false): Promise<void> {
    if (this.running) return;
    if (silent) this.silentResumes++;
    this.unclaimedStop = undefined;
    const resumed = this.waitFor<void>('resume', 3_000);
    await this.monitor.request(Cmd.exit);
    await resumed.catch(() => {
      if (silent) this.silentResumes = Math.max(0, this.silentResumes - 1);
      this.running = true; // no event: assume it runs
    });
  }

  /**
   * Runs `fn` with the machine stopped. If it was running, the stop our ping causes is hidden
   * from listeners and the machine is resumed afterwards (unless `stayStopped`, or a
   * breakpoint got there first, in which case the user sees that stop).
   */
  private async paused<T>(fn: () => Promise<T>, stayStopped = false): Promise<T> {
    if (!this.running) return fn();
    this.silentStops++;
    const stop = this.waitFor<StopInfo>('stop', 5_000);
    await this.monitor.request(Cmd.ping);
    const info = await stop;
    try {
      return await fn();
    } finally {
      const userStop = info.reason === 'breakpoint' || info.reason === 'jam';
      if (!stayStopped && !userStop && !this.monitor.isClosed) await this.doResume(true);
    }
  }

  // ── execution ─────────────────────────────────────────────────────────────────────────

  pause(): Promise<StopInfo> {
    return this.exclusive(async () => {
      if (!this.running) {
        const regs = await this.monitor.request(Cmd.registersGet, Buffer.from([0]));
        return { pc: this.byName(parseRegisters(regs.frame.body)).PC ?? 0, reason: 'pause' as const };
      }
      this.expected = 'pause';
      const stop = this.waitFor<StopInfo>('stop', 5_000);
      await this.monitor.request(Cmd.ping);
      const info = await stop;
      this.unclaimedStop = undefined;
      return info;
    });
  }

  resume(): Promise<void> {
    return this.exclusive(() => this.doResume());
  }

  private step(command: number, body?: Buffer): Promise<StopInfo> {
    return this.exclusive(async () => {
      if (this.running) throw new Error('Pause before stepping');
      this.expected = 'step';
      this.silentResumes++; // the 63 a step causes is not a "continue"
      this.unclaimedStop = undefined;
      const stop = this.waitFor<StopInfo>('stop', 10_000);
      await this.monitor.request(command, body);
      const info = await stop;
      this.unclaimedStop = undefined;
      return info;
    });
  }

  /** One instruction, into subroutines. */
  stepInstruction(count = 1): Promise<StopInfo> {
    return this.step(Cmd.advanceInstructions, advanceBody(false, count));
  }

  /** One instruction, over JSR. */
  stepOver(count = 1): Promise<StopInfo> {
    return this.step(Cmd.advanceInstructions, advanceBody(true, count));
  }

  /** Runs until the current subroutine returns (RTS/RTI). */
  stepOut(): Promise<StopInfo> {
    return this.step(Cmd.executeUntilReturn);
  }

  /** The next stop the user sees (breakpoint, jam, …); returns at once if one is unclaimed. */
  waitForStop(timeoutMs = 10_000): Promise<StopInfo> {
    if (this.unclaimedStop) {
      const s = this.unclaimedStop;
      this.unclaimedStop = undefined;
      return Promise.resolve(s);
    }
    return this.waitFor<StopInfo>('stop', timeoutMs).then((s) => {
      this.unclaimedStop = undefined;
      return s;
    });
  }

  /**
   * Commands that make VICE leave the monitor by themselves (reset, autostart). Stop first
   * without telling listeners, then wait for VICE's own resume (and resume if it does not).
   */
  private async selfResuming(command: number, body: Buffer, timeoutMs: number): Promise<void> {
    await this.paused(async () => undefined, true);
    this.silentResumes++;
    const resumed = this.waitFor<void>('resume', 2_000);
    await this.monitor.request(command, body, timeoutMs);
    try {
      await resumed;
    } catch {
      this.silentResumes = Math.max(0, this.silentResumes - 1);
      await this.doResume(true);
    }
  }

  reset(hard = false): Promise<void> {
    return this.exclusive(() => this.selfResuming(Cmd.reset, Buffer.from([hard ? 1 : 0]), 5_000));
  }

  /** Loads and runs a program (VICE's autostart: reset, load, RUN). */
  autostart(prg: string, run = true): Promise<void> {
    return this.exclusive(() => this.selfResuming(Cmd.autostart, autostartBody(prg, run), 15_000));
  }

  info(): Promise<ViceInfo> {
    return this.exclusive(() =>
      this.paused(async () => parseViceInfo((await this.monitor.request(Cmd.viceInfo)).frame.body)),
    );
  }

  // ── state ─────────────────────────────────────────────────────────────────────────────

  private byName(values: Map<number, number>): Registers {
    const out: Registers = {};
    for (const r of this.registerInfo) {
      const v = values.get(r.id);
      if (v !== undefined) out[r.name] = v;
    }
    return out;
  }

  async readRegisters(memspace: MemSpace = 0): Promise<Registers> {
    return this.exclusive(() =>
      this.paused(async () =>
        this.byName(
          parseRegisters((await this.monitor.request(Cmd.registersGet, Buffer.from([memspace]))).frame.body),
        ),
      ),
    );
  }

  /** Registers VICE pushed with the last stop (no round trip). */
  get registersAtStop(): Registers | undefined {
    return this.lastRegisters ? this.byName(this.lastRegisters) : undefined;
  }

  async writeRegister(name: string, value: number, memspace: MemSpace = 0): Promise<void> {
    const reg = this.registerInfo.find((r) => r.name.toUpperCase() === name.toUpperCase());
    if (!reg) throw new Error(`VICE has no register ${name}`);
    await this.exclusive(() =>
      this.paused(() =>
        this.monitor.request(Cmd.registersSet, registersSetBody(memspace, [{ id: reg.id, value }])),
      ),
    );
  }

  bankId(name: string | undefined): number {
    if (!name) return 0;
    const bank = this.banks.find((b) => b.name === name);
    if (!bank) throw new Error(`VICE has no memory bank "${name}" (has: ${this.bankNames.join(', ')})`);
    return bank.id;
  }

  /** Reads `length` bytes (split into ≤ 64 KiB requests; addresses wrap at $FFFF). */
  async readMemory(address: number, length: number, bank?: string, memspace: MemSpace = 0): Promise<Buffer> {
    if (length <= 0) return Buffer.alloc(0);
    const bankId = this.bankId(bank);
    return this.exclusive(() =>
      this.paused(async () => {
        const end = Math.min(address + length - 1, 0xffff);
        const r = await this.monitor.request(Cmd.memoryGet, memoryGetBody(address, end, memspace, bankId));
        return parseMemory(r.frame.body);
      }),
    );
  }

  async writeMemory(address: number, data: Uint8Array, bank?: string, memspace: MemSpace = 0): Promise<void> {
    const bankId = this.bankId(bank);
    await this.exclusive(() =>
      this.paused(() => this.monitor.request(Cmd.memorySet, memorySetBody(address, data, memspace, bankId))),
    );
  }

  // ── screen ────────────────────────────────────────────────────────────────────────────

  /**
   * The emulator's current frame (spec E1): 8-bit palette indexes for the whole picture
   * including borders, where the 320×200 screen sits inside it, and the RGB palette.
   */
  display(): Promise<DisplayFrame> {
    return this.exclusive(() =>
      this.paused(async () => {
        const d = (await this.monitor.request(Cmd.displayGet, Buffer.from([1, 0]), 10_000)).frame.body;
        const p = (await this.monitor.request(Cmd.paletteGet, Buffer.from([1]))).frame.body;
        return { ...parseDisplay(d), palette: parsePalette(p) };
      }),
    );
  }

  // ── checkpoints ───────────────────────────────────────────────────────────────────────

  async setCheckpoint(cp: CheckpointSpec, condition?: string): Promise<CheckpointInfo> {
    return this.exclusive(() =>
      this.paused(async () => {
        const info = parseCheckpoint(
          (await this.monitor.request(Cmd.checkpointSet, checkpointSetBody({ ...cp, temporary: false })))
            .frame.body,
        );
        if (cp.temporary) this.temporaries.add(info.id);
        if (condition) await this.monitor.request(Cmd.conditionSet, conditionSetBody(info.id, condition));
        return info;
      }),
    );
  }

  async deleteCheckpoint(id: number): Promise<void> {
    this.temporaries.delete(id);
    await this.exclusive(() => this.paused(() => this.monitor.request(Cmd.checkpointDelete, u32Body(id))));
  }

  async toggleCheckpoint(id: number, enabled: boolean): Promise<void> {
    await this.exclusive(() =>
      this.paused(() => this.monitor.request(Cmd.checkpointToggle, checkpointToggleBody(id, enabled))),
    );
  }

  async listCheckpoints(): Promise<CheckpointInfo[]> {
    return this.exclusive(() =>
      this.paused(async () => {
        const r = await this.monitor.request(Cmd.checkpointList);
        return r.extra.filter((f) => f.type === Cmd.checkpointGet).map((f) => parseCheckpoint(f.body));
      }),
    );
  }

  // ── teardown ──────────────────────────────────────────────────────────────────────────

  /** Disconnects; resumes first so VICE is not left frozen in the monitor. */
  async detach(): Promise<void> {
    if (this.monitor.isClosed) return;
    if (!this.running) await this.resume().catch(() => undefined);
    this.monitor.close();
  }

  /** Asks VICE to quit. */
  async quit(): Promise<void> {
    if (this.monitor.isClosed) return;
    await this.monitor.request(Cmd.quit, undefined, 2_000).catch(() => undefined);
    this.monitor.close();
  }
}
