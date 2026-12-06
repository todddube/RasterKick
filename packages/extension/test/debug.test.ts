/**
 * The VICE debug adapter, driven over DAP messages exactly as VS Code drives it.
 * The live part opens a VICE window, so it is opt-in: RK_RUN_EMULATORS=1.
 */
import type { DebugProtocol } from '@vscode/debugprotocol';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultDiscoverContext, findCandidates, runBuild } from '@rasterkick/core';
import { parseAddressExpression, ViceDebugSession } from '../src/debug/viceDebugSession';

const here = dirname(fileURLToPath(import.meta.url));

/** Minimal DAP client around an inline adapter. */
class DapClient {
  private seq = 1;
  private readonly waiting = new Map<number, (r: DebugProtocol.Response) => void>();
  readonly events: DebugProtocol.Event[] = [];
  private eventWaiters: { name: string; ok: (e: DebugProtocol.Event) => void }[] = [];

  constructor(private readonly adapter: ViceDebugSession) {
    adapter.onDidSendMessage((m) => {
      const msg = m as DebugProtocol.ProtocolMessage;
      if (msg.type === 'response') {
        const r = msg as DebugProtocol.Response;
        this.waiting.get(r.request_seq)?.(r);
        this.waiting.delete(r.request_seq);
      } else if (msg.type === 'event') {
        const e = msg as DebugProtocol.Event;
        if (process.env.RK_DAP_TRACE)
          console.error('EVENT', e.event, JSON.stringify(e.body ?? {}).slice(0, 200));
        const w = this.eventWaiters.find((x) => x.name === e.event);
        if (w) {
          this.eventWaiters = this.eventWaiters.filter((x) => x !== w);
          w.ok(e);
        } else this.events.push(e);
      }
    });
  }

  request<T extends DebugProtocol.Response>(command: string, args?: unknown): Promise<T> {
    const seq = this.seq++;
    return new Promise((ok) => {
      this.waiting.set(seq, ok as (r: DebugProtocol.Response) => void);
      this.adapter.handleMessage({ seq, type: 'request', command, arguments: args } as DebugProtocol.Request);
    });
  }

  /** The next event of this kind (an earlier unclaimed one counts). */
  event<T extends DebugProtocol.Event>(name: string, timeoutMs = 20_000): Promise<T> {
    const i = this.events.findIndex((e) => e.event === name);
    if (i >= 0) return Promise.resolve(this.events.splice(i, 1)[0] as T);
    return new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error(`no ${name} event within ${timeoutMs} ms`)), timeoutMs);
      this.eventWaiters.push({
        name,
        ok: (e) => {
          clearTimeout(t);
          ok(e as T);
        },
      });
    });
  }
}

describe('parseAddressExpression', () => {
  const labels = (n: string): number | undefined => (n === 'start' ? 0x0810 : undefined);
  it('reads $hex, 0xhex, decimal and labels', () => {
    expect(parseAddressExpression('$d020', labels)).toBe(0xd020);
    expect(parseAddressExpression('0x0400', labels)).toBe(0x0400);
    expect(parseAddressExpression('53280', labels)).toBe(53280);
    expect(parseAddressExpression('start', labels)).toBe(0x0810);
    expect(parseAddressExpression('70000', labels)).toBeUndefined();
    expect(parseAddressExpression('lda', labels)).toBeUndefined();
  });
});

describe('ViceDebugSession capabilities', () => {
  it('announces what the adapter supports', async () => {
    const dap = new DapClient(new ViceDebugSession());
    const r = await dap.request<DebugProtocol.InitializeResponse>('initialize', {
      adapterID: 'rasterkick',
      pathFormat: 'path',
    });
    expect(r.body).toMatchObject({
      supportsConfigurationDoneRequest: true,
      supportsDisassembleRequest: true,
      supportsReadMemoryRequest: true,
      supportsDataBreakpoints: true,
      supportsInstructionBreakpoints: true,
    });
  });
});

const ctx = defaultDiscoverContext({}, {});
const X64SC = findCandidates('x64sc', ctx)[0]?.path;
const JAR = findCandidates('kickass_jar', ctx)[0]?.path;
const JAVA = findCandidates('java', ctx)[0]?.path;
const live = process.env.RK_RUN_EMULATORS === '1' && !!X64SC && !!JAR && !!JAVA;

// Line numbers in core/test/fixtures/debug/stepper.asm.
const LINE = { inxAfterCall: 8, outerLda: 11, outerJsr: 12, outerSta: 13 };

describe.skipIf(!live)('ViceDebugSession against a real VICE', () => {
  let dap: DapClient;
  let source: string;

  const top = async (): Promise<DebugProtocol.StackFrame> => {
    const st = await dap.request<DebugProtocol.StackTraceResponse>('stackTrace', { threadId: 1 });
    return st.body.stackFrames[0]!;
  };
  const stopped = (): Promise<DebugProtocol.StoppedEvent> => dap.event<DebugProtocol.StoppedEvent>('stopped');

  beforeAll(async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'rk-dap-')));
    source = join(dir, 'main.asm');
    copyFileSync(join(here, '../../core/test/fixtures/debug/stepper.asm'), source);
    const build = await runBuild({
      java: JAVA!,
      kickassJar: JAR!,
      projectDir: dir,
      main: 'main.asm',
      outDir: 'bin',
      debugArtifacts: true,
    });
    expect(build.ok).toBe(true);

    dap = new DapClient(new ViceDebugSession());
    await dap.request('initialize', {
      adapterID: 'rasterkick',
      pathFormat: 'path',
      linesStartAt1: true,
      columnsStartAt1: true,
    });
    const launched = dap.request<DebugProtocol.LaunchResponse>('launch', {
      program: build.prg,
      debugInfo: build.dbg,
      x64sc: X64SC,
      video: 'ntsc',
      cwd: dir,
      viceArgs: ['+sound'],
      trace: !!process.env.RK_DAP_TRACE,
    });
    await dap.event('initialized');
    const bps = await dap.request<DebugProtocol.SetBreakpointsResponse>('setBreakpoints', {
      source: { path: source },
      // line 10 is the "outer:" label: the breakpoint moves to the first code line after it.
      breakpoints: [{ line: 10 }, { line: 1 }],
    });
    expect(bps.body.breakpoints[0]).toMatchObject({ verified: true, line: LINE.outerLda });
    expect(bps.body.breakpoints[1]?.verified).toBe(true); // comment line → BasicUpstart2's code
    await dap.request('setBreakpoints', { source: { path: source }, breakpoints: [{ line: 10 }] });
    await dap.request('configurationDone');
    const r = await launched;
    expect(r.success, r.message).toBe(true);
  }, 60_000);

  afterAll(async () => {
    // VS Code's Stop sends `terminate` and waits for a `terminated` event before `disconnect`.
    const ended = dap.event('terminated', 10_000);
    await dap.request('terminate');
    await ended;
    await dap.request('disconnect', { terminateDebuggee: true });
  });

  it('stops at the source breakpoint with a source location and a label name', async () => {
    const e = await stopped();
    expect(e.body.reason).toBe('breakpoint');
    const f = await top();
    expect(f).toMatchObject({ name: 'outer', line: LINE.outerLda });
    expect(f.source?.path).toBe(source);
  }, 30_000);

  it('steps over a line, over a JSR, and out of the subroutine', async () => {
    await dap.request('next', { threadId: 1 });
    expect((await stopped()).body.reason).toBe('step');
    expect((await top()).line).toBe(LINE.outerJsr);
    await dap.request('next', { threadId: 1 });
    await stopped();
    expect((await top()).line).toBe(LINE.outerSta);
    const scopes = await dap.request<DebugProtocol.ScopesResponse>('scopes', { frameId: 0 });
    const regs = await dap.request<DebugProtocol.VariablesResponse>('variables', {
      variablesReference: scopes.body.scopes[0]!.variablesReference,
    });
    expect(regs.body.variables.find((v) => v.name === 'A')?.value).toMatch(/^\$03/);
    await dap.request('stepOut', { threadId: 1 });
    await stopped();
    expect((await top()).line).toBe(LINE.inxAfterCall);
  });

  it('steps into a subroutine and shows the caller from the stack', async () => {
    await dap.request('continue', { threadId: 1 });
    await stopped(); // breakpoint at outer again
    await dap.request('next', { threadId: 1 });
    await stopped();
    await dap.request('stepIn', { threadId: 1 });
    await stopped();
    const st = await dap.request<DebugProtocol.StackTraceResponse>('stackTrace', { threadId: 1 });
    expect(st.body.stackFrames[0]?.name).toBe('inner');
    expect(st.body.stackFrames[1]).toMatchObject({ name: 'outer+2 (from stack)', line: LINE.outerJsr });
  });

  it('shows labels, hardware registers, memory, disassembly and hover values', async () => {
    const scopes = await dap.request<DebugProtocol.ScopesResponse>('scopes', { frameId: 0 });
    const labels = await dap.request<DebugProtocol.VariablesResponse>('variables', {
      variablesReference: scopes.body.scopes[1]!.variablesReference,
    });
    expect(labels.body.variables.map((v) => v.name)).toEqual(
      expect.arrayContaining(['start', 'outer', 'inner']),
    );
    const hw = await dap.request<DebugProtocol.VariablesResponse>('variables', {
      variablesReference: scopes.body.scopes[2]!.variablesReference,
    });
    expect(hw.body.variables.some((v) => v.name.startsWith('$D020'))).toBe(true);

    const f = await top();
    const dis = await dap.request<DebugProtocol.DisassembleResponse>('disassemble', {
      memoryReference: f.instructionPointerReference,
      instructionOffset: -2,
      instructionCount: 6,
    });
    expect(dis.body?.instructions[2]).toMatchObject({
      address: f.instructionPointerReference,
      instruction: 'clc',
    });

    const ev = await dap.request<DebugProtocol.EvaluateResponse>('evaluate', {
      expression: 'inner',
      context: 'hover',
    });
    expect(ev.body.result).toMatch(/^\$[0-9a-f]{4}: \$18/); // clc
    const mem = await dap.request<DebugProtocol.ReadMemoryResponse>('readMemory', {
      memoryReference: f.instructionPointerReference,
      count: 3,
    });
    expect(Buffer.from(mem.body!.data!, 'base64').toString('hex')).toBe('186902'); // clc; adc #2
  });

  it('watches a store with a data breakpoint', async () => {
    const info = await dap.request<DebugProtocol.DataBreakpointInfoResponse>('dataBreakpointInfo', {
      name: '$0400',
      variablesReference: 2,
    });
    expect(info.body.dataId).toBe('0x0400');
    await dap.request('setBreakpoints', { source: { path: source }, breakpoints: [] });
    await dap.request('setDataBreakpoints', { breakpoints: [{ dataId: '0x0400', accessType: 'write' }] });
    await dap.request('continue', { threadId: 1 });
    const e = await stopped();
    expect(e.body.reason).toBe('data breakpoint');
  });

  it('stops at a raster line with a function breakpoint, and again on the next frame', async () => {
    await dap.request('setDataBreakpoints', { breakpoints: [] });
    const set = await dap.request<DebugProtocol.SetFunctionBreakpointsResponse>('setFunctionBreakpoints', {
      breakpoints: [{ name: 'raster $32' }, { name: 'nosuchlabel' }],
    });
    expect(set.body.breakpoints[0]).toMatchObject({ verified: true });
    expect(set.body.breakpoints[1]?.verified).toBe(false);
    for (let i = 0; i < 2; i++) {
      await dap.request('continue', { threadId: 1 });
      const e = await stopped();
      expect(e.body).toMatchObject({ reason: 'function breakpoint', description: 'Raster line $32 (50)' });
      const scopes = await dap.request<DebugProtocol.ScopesResponse>('scopes', { frameId: 0 });
      const regs = await dap.request<DebugProtocol.VariablesResponse>('variables', {
        variablesReference: scopes.body.scopes[0]!.variablesReference,
      });
      expect(regs.body.variables.find((v) => v.name === 'Raster line')?.value).toBe('50');
    }
    await dap.request('setFunctionBreakpoints', { breakpoints: [] });
  });

  it('grabs the screen and decodes the VIC-II', async () => {
    const screen = await dap.request<DebugProtocol.Response>('rasterkick/screen');
    expect(screen.body).toMatchObject({ innerWidth: 320, innerHeight: 200 });
    const pixels = Buffer.from((screen.body as { pixels: string }).pixels, 'base64');
    expect(pixels.length).toBe(
      (screen.body as { width: number }).width * (screen.body as { height: number }).height,
    );
    expect((screen.body as { palette: unknown[] }).palette).toHaveLength(16);
    const vic = await dap.request<DebugProtocol.Response>('rasterkick/vic');
    const body = vic.body as { vic: { mode: string; screenAddress: number; bank: number }; text: string[] };
    expect(body.vic).toMatchObject({ mode: 'standard text', screenAddress: 0x0400, bank: 0 });
    expect(body.text[0]?.[0]).toBe('C'); // the program stores 3 (screen code "C") at $0400
    expect(body.text.join('\n')).toContain('READY.');
  });

  it('runs until a label and a raster line, and measures cycles between labels', async () => {
    await dap.request('setDataBreakpoints', { breakpoints: [] });
    await dap.request('setBreakpoints', { source: { path: source }, breakpoints: [] });
    const r = await dap.request<DebugProtocol.Response>('rasterkick/runUntil', { address: 'inner' });
    expect(r.body).toMatchObject({ stopped: true, reason: 'breakpoint' });
    await stopped();
    expect((await top()).name).toBe('inner');
    const raster = await dap.request<DebugProtocol.Response>('rasterkick/runUntil', { rasterLine: 100 });
    expect(raster.body).toMatchObject({ stopped: true });
    await stopped();
    const m = await dap.request<DebugProtocol.Response>('rasterkick/measure', { from: 'outer', to: 'inner' });
    const cycles = (m.body as { cycles: number }).cycles;
    // lda #1 (2) + jsr inner (6) = 8, plus up to ~43 if a badline steals cycles in between
    expect(cycles).toBeGreaterThanOrEqual(8);
    expect(cycles).toBeLessThan(60);
    expect(m.body).toMatchObject({ video: 'ntsc', frameCycles: 17095 });
    await stopped();
  }, 30_000);

  it('pauses a running program', async () => {
    await dap.request('setDataBreakpoints', { breakpoints: [] });
    await dap.request('continue', { threadId: 1 });
    await new Promise((r) => setTimeout(r, 300));
    await dap.request('pause', { threadId: 1 });
    expect((await stopped()).body.reason).toBe('pause');
  });
});

// ── The same adapter against RetroDebugger (M3 exit: same launch config, raster $32 in both) ──

const RD = findCandidates('retrodebugger', ctx)[0]?.path;
const rdLive = live && !!RD && process.platform === 'darwin';
const RD_STATE = join(homedir(), 'Library', 'RetroDebugger');

describe.skipIf(!rdLive)('RasterKick debug adapter against RetroDebugger', () => {
  let dap: DapClient;
  let source: string;
  let backup: string | undefined;
  const top = async (): Promise<DebugProtocol.StackFrame> =>
    (await dap.request<DebugProtocol.StackTraceResponse>('stackTrace', { threadId: 1 })).body.stackFrames[0]!;
  const stopped = (): Promise<DebugProtocol.StoppedEvent> => dap.event<DebugProtocol.StoppedEvent>('stopped');

  beforeAll(async () => {
    // RetroDebugger saves its state on exit and ignores $HOME: keep a copy to put back.
    if (existsSync(RD_STATE)) {
      backup = mkdtempSync(join(tmpdir(), 'rk-rd-state-'));
      cpSync(RD_STATE, backup, { recursive: true });
    }
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'rk-dap-rd-')));
    source = join(dir, 'main.asm');
    copyFileSync(join(here, '../../core/test/fixtures/debug/stepper.asm'), source);
    const build = await runBuild({
      java: JAVA!,
      kickassJar: JAR!,
      projectDir: dir,
      main: 'main.asm',
      outDir: 'bin',
      debugArtifacts: true,
    });
    dap = new DapClient(new ViceDebugSession());
    await dap.request('initialize', {
      adapterID: 'rasterkick',
      pathFormat: 'path',
      linesStartAt1: true,
      columnsStartAt1: true,
    });
    const launched = dap.request<DebugProtocol.LaunchResponse>('launch', {
      backend: 'retrodebugger',
      retrodebugger: RD,
      retrodebuggerHeadless: true,
      program: build.prg,
      debugInfo: build.dbg,
      x64sc: '',
      video: 'ntsc',
      cwd: dir,
    });
    await dap.event('initialized');
    await dap.request('setBreakpoints', { source: { path: source }, breakpoints: [{ line: 10 }] });
    await dap.request('configurationDone');
    const r = await launched;
    expect(r.success, r.message).toBe(true);
  }, 90_000);

  afterAll(async () => {
    const ended = dap.event('terminated', 15_000).catch(() => undefined);
    await dap?.request('terminate');
    await ended;
    await dap?.request('disconnect', { terminateDebuggee: true });
    for (let i = 0; i < 50 && pgrepRd(); i++) await new Promise((r) => setTimeout(r, 200));
    if (backup) {
      rmSync(RD_STATE, { recursive: true, force: true });
      cpSync(backup, RD_STATE, { recursive: true });
    }
  }, 30_000);

  it('stops at the source breakpoint', async () => {
    expect((await stopped()).body.reason).toBe('breakpoint');
    expect(await top()).toMatchObject({ name: 'outer', line: LINE.outerLda });
  }, 30_000);

  it('steps over a line, over a JSR, and out (emulated)', async () => {
    await dap.request('next', { threadId: 1 });
    await stopped();
    expect((await top()).line).toBe(LINE.outerJsr);
    await dap.request('next', { threadId: 1 });
    await stopped();
    expect((await top()).line).toBe(LINE.outerSta);
    await dap.request('stepOut', { threadId: 1 });
    await stopped();
    expect((await top()).line).toBe(LINE.inxAfterCall);
  });

  it('stops at raster line $32 (native) frame after frame', async () => {
    await dap.request('setBreakpoints', { source: { path: source }, breakpoints: [] });
    await dap.request('setFunctionBreakpoints', { breakpoints: [{ name: 'raster $32' }] });
    for (let i = 0; i < 2; i++) {
      await dap.request('continue', { threadId: 1 });
      const e = await stopped();
      expect(e.body).toMatchObject({ reason: 'function breakpoint', description: 'Raster line $32 (50)' });
    }
    await dap.request('setFunctionBreakpoints', { breakpoints: [] });
  });

  it('runs until a label and measures cycles with the cycle counter', async () => {
    const r = await dap.request<DebugProtocol.Response>('rasterkick/runUntil', { address: 'inner' });
    expect(r.body).toMatchObject({ stopped: true });
    await stopped();
    const m = await dap.request<DebugProtocol.Response>('rasterkick/measure', { from: 'outer', to: 'inner' });
    expect(m.body).toMatchObject({ method: 'cycle counter' });
    const cycles = (m.body as { cycles: number }).cycles;
    expect(cycles).toBeGreaterThanOrEqual(8);
    expect(cycles).toBeLessThan(60);
    await stopped();
  }, 30_000);

  it('grabs the screen (PNG) and the VIC-II, and says conditions need VICE', async () => {
    const screen = await dap.request<DebugProtocol.Response>('rasterkick/screen');
    expect(
      Buffer.from((screen.body as { png: string }).png, 'base64')
        .subarray(1, 4)
        .toString(),
    ).toBe('PNG');
    const vic = await dap.request<DebugProtocol.Response>('rasterkick/vic');
    expect((vic.body as { vic: { screenAddress: number } }).vic.screenAddress).toBe(0x0400);
    const bp = await dap.request<DebugProtocol.SetBreakpointsResponse>('setBreakpoints', {
      source: { path: source },
      breakpoints: [{ line: 11, condition: 'A == 1' }],
    });
    expect(bp.body.breakpoints[0]).toMatchObject({ verified: false });
    expect(bp.body.breakpoints[0]?.message).toMatch(/conditions/);
  });
});

function pgrepRd(): boolean {
  try {
    return execFileSync('pgrep', ['-f', 'Retro Debugger --mcp'], { encoding: 'utf8' }).trim().length > 0;
  } catch {
    return false;
  }
}
