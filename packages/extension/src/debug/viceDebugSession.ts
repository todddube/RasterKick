/**
 * Debug adapter (DAP) for VICE over the binary monitor (spec D3–D7, D9, D11, D12).
 *
 * No `vscode` import: it runs inline in the extension host today and can move to its own
 * package (spec/01 "debug-adapter") unchanged. Every launch argument arrives fully resolved
 * from the extension side (debugProvider.ts): paths, video standard, the built .prg/.dbg.
 */
import {
  Breakpoint,
  InitializedEvent,
  LoggingDebugSession,
  OutputEvent,
  Scope,
  Source,
  StackFrame,
  StoppedEvent,
  TerminatedEvent,
  Thread,
} from '@vscode/debugadapter';
import type { DebugProtocol } from '@vscode/debugprotocol';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import {
  basicSysAddress,
  callStackFromStack,
  decodeVic,
  screenText,
  CpOp,
  decode,
  formatFlags,
  freePort,
  launch,
  parseDebugDump,
  SourceMap,
  viceArgs,
  ViceSession,
  RetroDebuggerSession,
  isPngFrame,
  type DebugBackend,
  type DbgLabel,
  type DbgRange,
  type LaunchedProcess,
  type StopInfo,
  type VideoStandard,
} from '@rasterkick/core';

export interface RasterKickLaunchArgs extends DebugProtocol.LaunchRequestArguments {
  /** Which emulator to debug in. Default: VICE. */
  backend?: 'vice' | 'retrodebugger';
  /** RetroDebugger executable (backend "retrodebugger"). */
  retrodebugger?: string;
  /** RetroDebugger without its window (it still runs the program). */
  retrodebuggerHeadless?: boolean;
  /** Built program (.prg), absolute. */
  program: string;
  /** KickAss -debugdump output (.dbg): the source map. */
  debugInfo?: string;
  x64sc: string;
  video: VideoStandard;
  cwd?: string;
  stopOnEntry?: boolean;
  /** Label (or $hex address) stopOnEntry stops at. Default: "start". */
  entry?: string;
  /** Turn KickAss .break / .watch directives into breakpoints / watchpoints. Default true. */
  useDirectives?: boolean;
  warpOnLoad?: boolean;
  viceArgs?: string[];
  /** Port for the binary monitor; default: a free one. */
  port?: number;
  /** Protocol trace in the Debug Console. */
  trace?: boolean;
}

interface WatchSpec {
  readonly start: number;
  readonly end: number;
  readonly op: number;
  readonly condition?: string;
  readonly origin: string;
}

const THREAD = 1;
const REGISTERS = 1;
const LABELS = 2;
const HARDWARE = 3;

/** A few registers worth seeing on every stop (read without side effects). */
const HARDWARE_REGS: readonly [string, number][] = [
  ['$01 (CPU port)', 0x0001],
  ['$D011 (VIC control 1)', 0xd011],
  ['$D012 (raster)', 0xd012],
  ['$D016 (VIC control 2)', 0xd016],
  ['$D018 (memory setup)', 0xd018],
  ['$D019 (IRQ flags)', 0xd019],
  ['$D01A (IRQ enable)', 0xd01a],
  ['$D020 (border)', 0xd020],
  ['$D021 (background)', 0xd021],
  ['$DD00 (CIA2 port A, VIC bank)', 0xdd00],
];

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');
const hex4 = (n: number): string => n.toString(16).padStart(4, '0');

/** `$0810`, `0x0810`, `2064`, or a label. */
export function parseAddressExpression(
  text: string,
  labels: (name: string) => number | undefined,
): number | undefined {
  const t = text.trim();
  let m = /^\$([0-9a-f]{1,4})$/i.exec(t) ?? /^0x([0-9a-f]{1,4})$/i.exec(t);
  if (m?.[1]) return parseInt(m[1], 16);
  m = /^(\d{1,5})$/.exec(t);
  if (m?.[1]) {
    const n = Number(m[1]);
    return n <= 0xffff ? n : undefined;
  }
  return labels(t);
}

/** `raster $32`, `raster:50`, `raster 0x32`, `rl $32` → the raster line (0–311). */
export function parseRasterBreakpoint(name: string): number | undefined {
  const m = /^\s*(?:raster|rl)\s*[: ]\s*(\$[0-9a-f]+|0x[0-9a-f]+|\d+)\s*$/i.exec(name);
  if (!m?.[1]) return undefined;
  const t = m[1];
  const n = t.startsWith('$')
    ? parseInt(t.slice(1), 16)
    : t.toLowerCase().startsWith('0x')
      ? parseInt(t.slice(2), 16)
      : Number(t);
  return n >= 0 && n <= 311 ? n : undefined;
}

function normPath(p: string): string {
  const abs = resolve(p);
  return process.platform === 'win32' || process.platform === 'darwin' ? abs.toLowerCase() : abs;
}

export class ViceDebugSession extends LoggingDebugSession {
  private vice: LaunchedProcess | undefined;
  private session: DebugBackend | undefined;
  /** False when we attached to a RetroDebugger that was already running: leave it running. */
  private ownsEmulator = true;
  private map: SourceMap | undefined;
  private args: RasterKickLaunchArgs | undefined;
  /** Source map paths by normalised path (VS Code and the .dbg can differ in case on macOS). */
  private readonly dbgPathByNorm = new Map<string, string>();
  private c64Labels: DbgLabel[] = [];
  /** Checkpoint ids we own, by origin, so a new setBreakpoints call replaces the old ones. */
  private readonly sourceCheckpoints = new Map<string, number[]>();
  private instructionCheckpoints: number[] = [];
  /** Function breakpoints: checkpoint id → raster line (raster breakpoints) or undefined (labels). */
  private functionCheckpoints = new Map<number, number | undefined>();
  /** Raster line of the raster breakpoint we are stopped at (Continue must leave that line first). */
  private stoppedOnRaster: number | undefined;
  /** Load/store checkpoints currently in VICE (directive watches + the Watch view's data breakpoints). */
  private watchCheckpoints: number[] = [];
  private directiveWatches: WatchSpec[] = [];
  private userWatches: WatchSpec[] = [];
  /** Exec breakpoint addresses the user asked for, by origin (to tell them from internal stops). */
  private readonly userExec = new Map<string, number[]>();
  /**
   * Watchpoints are armed when the program reaches its entry (the BASIC SYS target): before
   * that, the KERNAL's boot and load would trip them (it writes $D020/$D021, screen memory...).
   */
  private entry: { address: number; checkpoint: number } | undefined;
  private armed = false;
  private stopOnEntryAt: number | undefined;
  private readonly configured: { done: () => void; promise: Promise<void> };
  /** While true, stops come from our own step/pause request and are reported by it. */
  private driving = false;
  private memory: Buffer | undefined;
  private terminated = false;

  constructor() {
    super();
    this.setDebuggerLinesStartAt1(true);
    this.setDebuggerColumnsStartAt1(true);
    let done!: () => void;
    const promise = new Promise<void>((r) => (done = r));
    this.configured = { done, promise };
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────────────────

  protected override initializeRequest(response: DebugProtocol.InitializeResponse): void {
    response.body = {
      supportsConfigurationDoneRequest: true,
      supportsConditionalBreakpoints: true,
      supportsEvaluateForHovers: true,
      supportsSetVariable: true,
      supportsReadMemoryRequest: true,
      supportsWriteMemoryRequest: true,
      supportsDisassembleRequest: true,
      supportsInstructionBreakpoints: true,
      supportsSteppingGranularity: true,
      supportsDataBreakpoints: true,
      supportsFunctionBreakpoints: true,
      supportsTerminateRequest: true,
      supportsValueFormattingOptions: false,
    };
    this.sendResponse(response);
  }

  protected override async launchRequest(
    response: DebugProtocol.LaunchResponse,
    args: RasterKickLaunchArgs,
  ): Promise<void> {
    this.args = args;
    try {
      if (args.debugInfo) this.loadDebugInfo(args.debugInfo);
      else this.log('No .dbg file: breakpoints in source and source stepping are unavailable.\n');

      if (args.backend === 'retrodebugger') await this.startRetroDebugger(args);
      else await this.startVice(args);
      this.session!.on('stopped', (s) => this.onStopped(s));
      this.session!.on('closed', () => this.end('The emulator closed the connection.'));

      // Breakpoints now, before the program can run into them.
      this.sendEvent(new InitializedEvent());
      await Promise.race([this.configured.promise, new Promise((r) => setTimeout(r, 5_000))]);

      if (args.useDirectives !== false) await this.setDirectiveBreakpoints();
      await this.prepareEntry(args);

      await this.session!.autostart(args.program);
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 1, `RasterKick: could not start debugging: ${(e as Error).message}`);
      this.vice?.kill();
    }
  }

  private async startVice(args: RasterKickLaunchArgs): Promise<void> {
    const port = args.port ?? (await freePort());
    const viceArgv = viceArgs({
      x64sc: args.x64sc,
      prg: '', // autostarted over the monitor once breakpoints are in
      video: args.video,
      autostartMode: 'inject',
      warpOnLoad: args.warpOnLoad ?? true,
      jamAction: 2, // enter the monitor: reported as an exception stop
      logFile: `${args.program}-vice.log`,
      binaryMonitorPort: port,
      extraArgs: args.viceArgs ?? [],
    });
    this.log(`VICE: ${[args.x64sc, ...viceArgv].join(' ')}\n`);
    this.vice = launch(args.x64sc, viceArgv, { cwd: args.cwd });
    void this.vice.exited.then(() => this.end('VICE exited.'));
    this.session = await ViceSession.connect({
      port,
      timeoutMs: 20_000,
      trace: args.trace ? (l) => this.log(`${l}\n`) : undefined,
    });
  }

  /**
   * RetroDebugger with its WebSocket server: attach when one is already running, otherwise start
   * it with --mcp-server (window) or --mcp-headless, which turn the server on without changing
   * RetroDebugger's settings.
   */
  private async startRetroDebugger(args: RasterKickLaunchArgs): Promise<void> {
    try {
      this.session = await RetroDebuggerSession.connect({ timeoutMs: 400 });
      this.ownsEmulator = false;
      this.log('Attached to the RetroDebugger that is already running (it stays open when you stop).\n');
      return;
    } catch {
      // none running: start one
    }
    if (!args.retrodebugger) throw new Error('RetroDebugger was not found: run RasterKick: Doctor.');
    const argv = [
      args.retrodebuggerHeadless ? '--mcp-headless' : '--mcp-server',
      '-c64',
      ...(args.debugInfo ? ['-debuginfo', args.debugInfo] : []),
    ];
    this.log(`RetroDebugger: ${[args.retrodebugger, ...argv].join(' ')}\n`);
    this.vice = launch(args.retrodebugger, argv, { cwd: args.cwd });
    void this.vice.exited.then(() => this.end('RetroDebugger exited.'));
    this.session = await RetroDebuggerSession.connect({ timeoutMs: 30_000 });
  }

  protected override configurationDoneRequest(response: DebugProtocol.ConfigurationDoneResponse): void {
    this.configured.done();
    this.sendResponse(response);
  }

  protected override async disconnectRequest(
    response: DebugProtocol.DisconnectResponse,
    args: DebugProtocol.DisconnectArguments,
  ): Promise<void> {
    await this.stopVice(args.terminateDebuggee !== false);
    this.sendResponse(response);
  }

  protected override async terminateRequest(response: DebugProtocol.TerminateResponse): Promise<void> {
    await this.stopVice(true);
    this.sendResponse(response);
    // VS Code waits for this before it sends `disconnect` and ends the session.
    this.sendEvent(new TerminatedEvent());
  }

  private async stopVice(kill: boolean): Promise<void> {
    this.terminated = true;
    if (kill && this.ownsEmulator) {
      await this.session?.quit().catch(() => undefined);
      this.vice?.kill();
    } else {
      await this.session?.detach().catch(() => undefined);
    }
  }

  private end(reason: string): void {
    if (this.terminated) return;
    this.terminated = true;
    this.log(`${reason}\n`);
    this.sendEvent(new TerminatedEvent());
  }

  private log(text: string, category: 'console' | 'stderr' = 'console'): void {
    this.sendEvent(new OutputEvent(text, category));
  }

  // ── source map ────────────────────────────────────────────────────────────────────────

  private loadDebugInfo(file: string): void {
    const info = parseDebugDump(readFileSync(file, 'utf8'));
    this.map = new SourceMap(info);
    this.dbgPathByNorm.clear();
    for (const s of info.sources) if (!s.inJar) this.dbgPathByNorm.set(normPath(s.path), s.path);
    // C64 code only: segments with a dest (1541 drive code) live in another address space.
    const c64 = new Set(info.segments.filter((s) => !s.dest).map((s) => s.name));
    this.c64Labels = info.labels.filter((l) => c64.has(l.segment));
  }

  private isC64(r: DbgRange): boolean {
    return this.map?.info.segments.find((s) => s.name === r.segment)?.dest === '';
  }

  private rangeAt(address: number): DbgRange | undefined {
    const r = this.map?.findByAddress(address);
    return r && this.isC64(r) ? r : undefined;
  }

  private labelAddress = (name: string): number | undefined =>
    this.c64Labels.find((l) => l.name === name)?.address;

  /** `outer+2` style name for an address, from the nearest label at or below it. */
  private symbolFor(address: number): string | undefined {
    let best: DbgLabel | undefined;
    for (const l of this.c64Labels) {
      if (l.address <= address && (!best || l.address > best.address)) best = l;
    }
    if (!best || address - best.address > 0x400) return undefined;
    return address === best.address ? best.name : `${best.name}+${address - best.address}`;
  }

  private sourceOf(r: DbgRange): Source | undefined {
    if (r.source.inJar) return undefined; // autoinclude.asm etc.: shown as disassembly for now
    return new Source(basename(r.source.path), r.source.path);
  }

  // ── breakpoints ───────────────────────────────────────────────────────────────────────

  protected override async setBreakPointsRequest(
    response: DebugProtocol.SetBreakpointsResponse,
    args: DebugProtocol.SetBreakpointsArguments,
  ): Promise<void> {
    const path = args.source.path ?? '';
    const key = normPath(path);
    const session = this.session;
    const results: DebugProtocol.Breakpoint[] = [];
    if (session) {
      for (const id of this.sourceCheckpoints.get(key) ?? [])
        await session.deleteCheckpoint(id).catch(() => undefined);
    }
    const ids: number[] = [];
    const addresses: number[] = [];
    const dbgPath = this.dbgPathByNorm.get(key);
    for (const bp of args.breakpoints ?? []) {
      const found = dbgPath && this.map ? this.addressesNear(dbgPath, bp.line) : undefined;
      if (!found || !session) {
        const b = new Breakpoint(false, bp.line) as DebugProtocol.Breakpoint;
        b.message = !this.map
          ? 'No debug info (.dbg): build with debug artifacts.'
          : !dbgPath
            ? 'This file is not part of the build.'
            : 'No code at or after this line.';
        results.push(b);
        continue;
      }
      try {
        for (const address of found.addresses) {
          const cp = await session.setCheckpoint(
            { start: address, op: CpOp.exec },
            bp.condition || undefined,
          );
          ids.push(cp.id);
          addresses.push(address);
        }
        const b = new Breakpoint(true, found.line) as DebugProtocol.Breakpoint;
        b.instructionReference = `0x${hex4(found.addresses[0] ?? 0)}`;
        results.push(b);
      } catch (e) {
        const b = new Breakpoint(false, bp.line) as DebugProtocol.Breakpoint;
        b.message = `VICE refused the breakpoint${bp.condition ? ' (check the condition syntax, e.g. A == $10)' : ''}: ${(e as Error).message}`;
        results.push(b);
      }
    }
    this.sourceCheckpoints.set(key, ids);
    this.userExec.set(`source:${key}`, addresses);
    response.body = { breakpoints: results };
    this.sendResponse(response);
  }

  /** Addresses for `line`, or the first line with code within the next 20 (comments, labels). */
  private addressesNear(dbgPath: string, line: number): { line: number; addresses: number[] } | undefined {
    for (let l = line; l < line + 20; l++) {
      const ranges = (this.map?.findByLine(dbgPath, l) ?? []).filter((r) => this.isC64(r));
      if (ranges.length) return { line: l, addresses: [...new Set(ranges.map((r) => r.start))] };
    }
    return undefined;
  }

  protected override async setInstructionBreakpointsRequest(
    response: DebugProtocol.SetInstructionBreakpointsResponse,
    args: DebugProtocol.SetInstructionBreakpointsArguments,
  ): Promise<void> {
    const session = this.session;
    if (session)
      for (const id of this.instructionCheckpoints) await session.deleteCheckpoint(id).catch(() => undefined);
    this.instructionCheckpoints = [];
    this.userExec.delete('instructions');
    const out: DebugProtocol.Breakpoint[] = [];
    for (const bp of args.breakpoints) {
      const address = (parseInt(bp.instructionReference, 16) + (bp.offset ?? 0)) & 0xffff;
      if (!session || Number.isNaN(address)) {
        out.push({ verified: false });
        continue;
      }
      const cp = await session.setCheckpoint({ start: address, op: CpOp.exec }, bp.condition || undefined);
      this.instructionCheckpoints.push(cp.id);
      this.userExec.set('instructions', [...(this.userExec.get('instructions') ?? []), address]);
      out.push({ verified: true, instructionReference: `0x${hex4(address)}` });
    }
    response.body = { breakpoints: out };
    this.sendResponse(response);
  }

  /**
   * Function breakpoints (Breakpoints view → +): `raster $32` / `raster 50` stops when the
   * raster beam reaches that line (D10); any other name is a label or address.
   */
  protected override async setFunctionBreakPointsRequest(
    response: DebugProtocol.SetFunctionBreakpointsResponse,
    args: DebugProtocol.SetFunctionBreakpointsArguments,
  ): Promise<void> {
    const session = this.session;
    if (session) {
      for (const id of this.functionCheckpoints.keys())
        await session.deleteCheckpoint(id).catch(() => undefined);
    }
    this.functionCheckpoints = new Map();
    this.userExec.delete('functions');
    const out: DebugProtocol.Breakpoint[] = [];
    for (const bp of args.breakpoints) {
      const raster = parseRasterBreakpoint(bp.name);
      if (!session) {
        out.push({ verified: false, message: 'Not connected to the emulator.' });
        continue;
      }
      try {
        if (
          raster !== undefined &&
          session.capabilities.rasterBreakpoints === 'native' &&
          session.setRasterBreakpoint
        ) {
          if (bp.condition) throw new Error('raster breakpoints in RetroDebugger cannot have conditions');
          const cp = await session.setRasterBreakpoint(raster);
          this.functionCheckpoints.set(cp.id, raster);
          out.push({ verified: true, message: `Raster line $${raster.toString(16)} (${raster})` });
          continue;
        }
        if (raster !== undefined) {
          // Any instruction while the beam is on that line. No cost to emulation speed (spike S3).
          const extra = bp.condition ? ` && (${bp.condition})` : '';
          const cp = await session.setCheckpoint(
            { start: 0, end: 0xffff, op: CpOp.exec },
            `RL == $${raster.toString(16)}${extra}`,
          );
          this.functionCheckpoints.set(cp.id, raster);
          out.push({ verified: true, message: `Raster line $${raster.toString(16)} (${raster})` });
          continue;
        }
        const address = parseAddressExpression(bp.name, this.labelAddress);
        if (address === undefined) {
          out.push({
            verified: false,
            message: `"${bp.name}" is not a label. Use a label, an address, or "raster $32".`,
          });
          continue;
        }
        const cp = await session.setCheckpoint({ start: address, op: CpOp.exec }, bp.condition || undefined);
        this.functionCheckpoints.set(cp.id, undefined);
        this.userExec.set('functions', [...(this.userExec.get('functions') ?? []), address]);
        out.push({ verified: true, instructionReference: `0x${hex4(address)}` });
      } catch (e) {
        out.push({ verified: false, message: `VICE refused it: ${(e as Error).message}` });
      }
    }
    response.body = { breakpoints: out };
    this.sendResponse(response);
  }

  protected override dataBreakpointInfoRequest(
    response: DebugProtocol.DataBreakpointInfoResponse,
    args: DebugProtocol.DataBreakpointInfoArguments,
  ): void {
    // Labels and memory addresses can be watched (VICE store/load checkpoints).
    const address =
      args.variablesReference === REGISTERS
        ? undefined
        : parseAddressExpression(args.name, this.labelAddress);
    response.body =
      address === undefined
        ? { dataId: null, description: 'Only labels and addresses can be watched.' }
        : {
            dataId: `0x${hex4(address)}`,
            description: `${args.name} ($${hex4(address)})`,
            accessTypes: ['write', 'read', 'readWrite'],
            canPersist: true,
          };
    this.sendResponse(response);
  }

  protected override async setDataBreakpointsRequest(
    response: DebugProtocol.SetDataBreakpointsResponse,
    args: DebugProtocol.SetDataBreakpointsArguments,
  ): Promise<void> {
    const out: DebugProtocol.Breakpoint[] = [];
    this.userWatches = [];
    for (const bp of args.breakpoints) {
      const address = parseInt(bp.dataId, 16);
      if (Number.isNaN(address)) {
        out.push({ verified: false });
        continue;
      }
      const op =
        bp.accessType === 'read'
          ? CpOp.load
          : bp.accessType === 'readWrite'
            ? CpOp.load | CpOp.store
            : CpOp.store;
      this.userWatches.push({
        start: address,
        end: address,
        op,
        condition: bp.condition || undefined,
        origin: 'data',
      });
      out.push(
        this.armed
          ? { verified: true }
          : {
              verified: true,
              message: 'Armed when the program starts (the KERNAL would trip it while loading).',
            },
      );
    }
    if (this.armed) await this.applyWatches();
    response.body = { breakpoints: out };
    this.sendResponse(response);
  }

  /** Replaces every load/store checkpoint with the current directive + user watches. */
  private async applyWatches(): Promise<void> {
    const session = this.session;
    if (!session) return;
    for (const id of this.watchCheckpoints) await session.deleteCheckpoint(id).catch(() => undefined);
    this.watchCheckpoints = [];
    for (const w of [...this.directiveWatches, ...this.userWatches]) {
      try {
        const cp = await session.setCheckpoint({ start: w.start, end: w.end, op: w.op }, w.condition);
        this.watchCheckpoints.push(cp.id);
      } catch (e) {
        this.log(`${w.origin} at $${hex4(w.start)} ignored: ${(e as Error).message}\n`, 'stderr');
      }
    }
  }

  /** KickAss `.break` and `.watch` directives (D9). */
  private async setDirectiveBreakpoints(): Promise<void> {
    const session = this.session;
    const info = this.map?.info;
    if (!session || !info) return;
    const c64 = new Set(info.segments.filter((s) => !s.dest).map((s) => s.name));
    const condition = (arg: string): string | undefined => arg.replace(/^"|"$/g, '').trim() || undefined;
    const breaks = info.breakpoints.filter((x) => c64.has(x.segment));
    this.userExec.set(
      'directives',
      breaks.map((b) => b.address),
    );
    for (const b of breaks) {
      await session
        .setCheckpoint({ start: b.address, op: CpOp.exec }, condition(b.argument))
        .catch((e: Error) => this.log(`.break at $${hex4(b.address)} ignored: ${e.message}\n`, 'stderr'));
    }
    this.directiveWatches = info.watchpoints
      .filter((x) => c64.has(x.segment))
      .map((w) => {
        const arg = w.argument.toLowerCase();
        const op = arg.includes('store')
          ? CpOp.store
          : arg.includes('load')
            ? CpOp.load
            : CpOp.load | CpOp.store;
        return { start: w.address1, end: w.address2 ?? w.address1, op, origin: '.watch' };
      });
  }

  /**
   * Finds the program entry (BASIC SYS target), stops there silently to arm the watchpoints,
   * and sets up stopOnEntry.
   */
  private async prepareEntry(args: RasterKickLaunchArgs): Promise<void> {
    const session = this.session!;
    if (args.stopOnEntry) {
      const label = args.entry ?? 'start';
      this.stopOnEntryAt = parseAddressExpression(label, this.labelAddress);
      if (this.stopOnEntryAt === undefined) {
        this.log(
          `stopOnEntry: no label "${label}" in the debug info; set "entry" in launch.json.\n`,
          'stderr',
        );
      }
    }
    const sys = basicSysAddress(readFileSync(args.program));
    if (sys === undefined) {
      // No BASIC start line: arm now, and stop on entry with a plain temporary breakpoint.
      this.armed = true;
      await this.applyWatches();
      if (this.stopOnEntryAt !== undefined) {
        await session.setCheckpoint({ start: this.stopOnEntryAt, op: CpOp.exec, temporary: true });
        this.userExec.set('entry', [this.stopOnEntryAt]);
      }
      return;
    }
    const cp = await session.setCheckpoint({ start: sys, op: CpOp.exec });
    this.entry = { address: sys, checkpoint: cp.id };
    if (this.stopOnEntryAt !== undefined && this.stopOnEntryAt !== sys) {
      await session.setCheckpoint({ start: this.stopOnEntryAt, op: CpOp.exec, temporary: true });
      this.userExec.set('entry', [this.stopOnEntryAt]);
    }
  }

  /** At the program entry: arm the watchpoints, then stop (if the user wants to) or go on. */
  private async arm(stop: StopInfo): Promise<void> {
    const session = this.session!;
    this.armed = true;
    const entry = this.entry!;
    this.entry = undefined;
    await session.deleteCheckpoint(entry.checkpoint).catch(() => undefined);
    await this.applyWatches();
    const userWants =
      this.stopOnEntryAt === entry.address ||
      [...this.userExec.values()].some((list) => list.includes(stop.pc));
    if (userWants) this.reportStop({ pc: stop.pc, reason: 'breakpoint' });
    else await session.resume();
  }

  // ── execution ─────────────────────────────────────────────────────────────────────────

  private onStopped(s: StopInfo): void {
    this.memory = undefined;
    if (this.driving) return;
    if (this.entry && s.reason === 'breakpoint' && s.pc === this.entry.address) {
      void this.arm(s).catch((e: Error) => this.log(`${e.message}\n`, 'stderr'));
      return;
    }
    this.reportStop(s);
  }

  private reportStop(s: StopInfo): void {
    let reason = 'pause';
    let text: string | undefined;
    this.stoppedOnRaster = undefined;
    if (s.reason === 'breakpoint') {
      const op = s.checkpoint?.op ?? CpOp.exec;
      reason = op & CpOp.exec ? 'breakpoint' : 'data breakpoint';
      const raster = s.checkpoint ? this.functionCheckpoints.get(s.checkpoint.id) : undefined;
      if (raster !== undefined) {
        reason = 'function breakpoint';
        text = `Raster line $${raster.toString(16)} (${raster})`;
        this.stoppedOnRaster = raster;
      } else if (s.checkpoint && this.functionCheckpoints.has(s.checkpoint.id)) {
        reason = 'function breakpoint';
      }
    } else if (s.reason === 'jam') {
      reason = 'exception';
      text = `CPU JAM at $${hex4(s.pc)}: the 6510 hit a KIL opcode (often a jump into data).`;
    } else if (s.reason === 'step') {
      reason = 'step';
    }
    const e = new StoppedEvent(reason, THREAD, text) as DebugProtocol.StoppedEvent;
    e.body.allThreadsStopped = true;
    if (text) e.body.description = text;
    this.sendEvent(e);
  }

  /** Runs a step-like operation; its stop (not the session event) is what VS Code sees. */
  private async drive(
    response: DebugProtocol.Response,
    op: (session: DebugBackend) => Promise<StopInfo>,
  ): Promise<void> {
    const session = this.session;
    if (!session) return this.sendErrorResponse(response, 2, 'Not connected to the emulator.');
    this.driving = true;
    this.sendResponse(response);
    try {
      const stop = await op(session);
      this.memory = undefined;
      this.reportStop(stop);
    } catch (e) {
      this.log(`${(e as Error).message}\n`, 'stderr');
    } finally {
      this.driving = false;
    }
  }

  /** Repeats `step` until the source line changes (a macro or pseudo-command is one line). */
  private async lineStep(session: DebugBackend, step: () => Promise<StopInfo>): Promise<StopInfo> {
    const pc0 = (await session.readRegisters()).PC ?? 0;
    const from = this.rangeAt(pc0);
    let stop = await step();
    for (let i = 0; from && i < 1000 && stop.reason === 'step'; i++) {
      const now = this.rangeAt(stop.pc);
      if (!now || now.source.path !== from.source.path || now.line1 !== from.line1) break;
      stop = await step();
    }
    return stop;
  }

  protected override async continueRequest(response: DebugProtocol.ContinueResponse): Promise<void> {
    this.memory = undefined;
    response.body = { allThreadsContinued: true };
    this.sendResponse(response);
    await this.leaveRasterLine();
    await this.session?.resume();
  }

  /**
   * After a raster breakpoint the condition stays true for the rest of that line: step out of
   * the line first (a few dozen instructions), so Continue goes to the next frame.
   */
  private async leaveRasterLine(): Promise<void> {
    const line = this.stoppedOnRaster;
    const session = this.session;
    this.stoppedOnRaster = undefined;
    // Native raster breakpoints (RetroDebugger) fire once per frame already.
    if (line === undefined || !session || session.capabilities.rasterBreakpoints === 'native') return;
    // Our raster checkpoints for this line would fire on every step: switch them off meanwhile.
    const ids = [...this.functionCheckpoints].filter(([, l]) => l === line).map(([id]) => id);
    this.driving = true;
    try {
      for (const id of ids) await session.toggleCheckpoint(id, false);
      for (let i = 0; i < 400 && (await session.readRegisters()).LIN === line; i++) {
        const stop = await session.stepInstruction();
        if (stop.reason !== 'step') break; // a JAM or another breakpoint on the way
      }
    } finally {
      for (const id of ids) await session.toggleCheckpoint(id, true).catch(() => undefined);
      this.driving = false;
    }
  }

  protected override async nextRequest(
    response: DebugProtocol.NextResponse,
    args: DebugProtocol.NextArguments,
  ): Promise<void> {
    await this.drive(response, (s) =>
      args.granularity === 'instruction' ? s.stepOver() : this.lineStep(s, () => s.stepOver()),
    );
  }

  protected override async stepInRequest(
    response: DebugProtocol.StepInResponse,
    args: DebugProtocol.StepInArguments,
  ): Promise<void> {
    await this.drive(response, (s) =>
      args.granularity === 'instruction' ? s.stepInstruction() : this.lineStep(s, () => s.stepInstruction()),
    );
  }

  protected override async stepOutRequest(response: DebugProtocol.StepOutResponse): Promise<void> {
    await this.drive(response, (s) => s.stepOut());
  }

  protected override async pauseRequest(response: DebugProtocol.PauseResponse): Promise<void> {
    await this.drive(response, (s) => s.pause());
  }

  // ── state ─────────────────────────────────────────────────────────────────────────────

  protected override threadsRequest(response: DebugProtocol.ThreadsResponse): void {
    response.body = { threads: [new Thread(THREAD, '6510')] };
    this.sendResponse(response);
  }

  /** The whole 64 KiB as the CPU sees it, read once per stop. */
  private async mem(): Promise<Buffer> {
    if (!this.memory) this.memory = await this.session!.readMemory(0, 0x10000, 'cpu');
    return this.memory;
  }

  protected override async stackTraceRequest(response: DebugProtocol.StackTraceResponse): Promise<void> {
    const session = this.session;
    if (!session) return this.sendErrorResponse(response, 2, 'Not connected to the emulator.');
    try {
      const regs = await session.readRegisters();
      const m = await this.mem();
      const read = (a: number): number => m[a & 0xffff] ?? 0;
      const pcs = [regs.PC ?? 0, ...callStackFromStack(regs.SP ?? 0xff, read)];
      const frames = pcs.map((pc, i) => {
        const r = this.rangeAt(pc);
        const name = this.symbolFor(pc) ?? `$${hex4(pc)}`;
        const f = new StackFrame(
          i,
          i === 0 ? name : `${name} (from stack)`,
          r && this.sourceOf(r),
          r?.line1,
          r?.col1,
        );
        (f as DebugProtocol.StackFrame).instructionPointerReference = `0x${hex4(pc)}`;
        if (!r) (f as DebugProtocol.StackFrame).presentationHint = 'subtle';
        return f;
      });
      response.body = { stackFrames: frames, totalFrames: frames.length };
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  protected override scopesRequest(response: DebugProtocol.ScopesResponse): void {
    response.body = {
      scopes: [
        new Scope('Registers', REGISTERS, false),
        new Scope('Labels', LABELS, false),
        new Scope('Hardware', HARDWARE, true),
      ],
    };
    this.sendResponse(response);
  }

  protected override async variablesRequest(
    response: DebugProtocol.VariablesResponse,
    args: DebugProtocol.VariablesArguments,
  ): Promise<void> {
    const session = this.session;
    if (!session) return this.sendErrorResponse(response, 2, 'Not connected to the emulator.');
    try {
      const variables: DebugProtocol.Variable[] = [];
      if (args.variablesReference === REGISTERS) {
        const r = await session.readRegisters();
        for (const name of ['PC', 'A', 'X', 'Y', 'SP']) {
          const v = r[name];
          if (v === undefined) continue;
          const wide = name === 'PC';
          variables.push({
            name,
            value: wide ? `$${hex4(v)}` : `$${hex2(v)}  (${v})`,
            type: wide ? 'word' : 'byte',
            variablesReference: 0,
            ...(wide ? { memoryReference: `0x${hex4(v)}` } : {}),
          });
        }
        if (r.FL !== undefined)
          variables.push({ name: 'Flags', value: formatFlags(r.FL), variablesReference: 0 });
        if (r.LIN !== undefined)
          variables.push({ name: 'Raster line', value: String(r.LIN), variablesReference: 0 });
        if (r.CYC !== undefined)
          variables.push({ name: 'Cycle', value: String(r.CYC), variablesReference: 0 });
      } else if (args.variablesReference === LABELS) {
        const m = await this.mem();
        for (const l of [...this.c64Labels].sort((a, b) => a.address - b.address)) {
          const b = m[l.address] ?? 0;
          variables.push({
            name: l.name,
            value: `$${hex4(l.address)}: $${hex2(b)}  (${b})`,
            type: 'label',
            variablesReference: 0,
            memoryReference: `0x${hex4(l.address)}`,
            evaluateName: l.name,
          });
        }
      } else if (args.variablesReference === HARDWARE) {
        const m = await this.mem();
        for (const [name, address] of HARDWARE_REGS) {
          const b = m[address] ?? 0;
          variables.push({
            name,
            value: `$${hex2(b)}  %${b.toString(2).padStart(8, '0')}`,
            variablesReference: 0,
            memoryReference: `0x${hex4(address)}`,
          });
        }
      }
      response.body = { variables };
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  protected override async setVariableRequest(
    response: DebugProtocol.SetVariableResponse,
    args: DebugProtocol.SetVariableArguments,
  ): Promise<void> {
    const session = this.session;
    const value = parseAddressExpression(args.value, () => undefined);
    if (!session || value === undefined) {
      return this.sendErrorResponse(response, 4, 'Enter a number: $ff, 0xff or 255.');
    }
    try {
      if (args.variablesReference === REGISTERS) {
        const reg = args.name === 'Flags' ? 'FL' : args.name;
        await session.writeRegister(reg, value);
        response.body = { value: reg === 'PC' ? `$${hex4(value)}` : `$${hex2(value)}  (${value})` };
      } else {
        const address =
          args.variablesReference === LABELS
            ? this.labelAddress(args.name)
            : HARDWARE_REGS.find(([n]) => n === args.name)?.[1];
        if (address === undefined) return this.sendErrorResponse(response, 4, `Unknown ${args.name}`);
        await session.writeMemory(address, Buffer.from([value & 0xff]));
        this.memory = undefined;
        response.body = { value: `$${hex2(value & 0xff)}  (${value & 0xff})` };
      }
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  protected override async evaluateRequest(
    response: DebugProtocol.EvaluateResponse,
    args: DebugProtocol.EvaluateArguments,
  ): Promise<void> {
    const session = this.session;
    const expr = args.expression.trim();
    if (!session) return this.sendErrorResponse(response, 2, 'Not connected to the emulator.');
    try {
      const regs = await session.readRegisters();
      const reg = Object.keys(regs).find((k) => k.toLowerCase() === expr.toLowerCase());
      if (reg) {
        const v = regs[reg] ?? 0;
        response.body = { result: `$${v > 0xff ? hex4(v) : hex2(v)}  (${v})`, variablesReference: 0 };
        return this.sendResponse(response);
      }
      const address = parseAddressExpression(expr, this.labelAddress);
      if (address === undefined) {
        // Mnemonics and directives under the mouse are not expressions.
        return this.sendErrorResponse(response, 5, `Unknown symbol ${expr}`, undefined, undefined);
      }
      const m = await this.mem();
      const lo = m[address] ?? 0;
      const hi = m[(address + 1) & 0xffff] ?? 0;
      response.body = {
        result: `$${hex4(address)}: $${hex2(lo)} (${lo}), word $${hex4(lo | (hi << 8))}`,
        variablesReference: 0,
        memoryReference: `0x${hex4(address)}`,
      };
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  // ── C64 views (custom requests) ──────────────────────────────────────────────────────

  /**
   * `rasterkick/screen`: the current frame (indexed pixels + palette).
   * `rasterkick/vic`: VIC-II state in words, plus the text on the screen.
   * Both also work while the program runs (VICE pauses for a moment).
   */
  protected override async customRequest(
    command: string,
    response: DebugProtocol.Response,
    args: unknown,
  ): Promise<void> {
    const session = this.session;
    if (!session) return this.sendErrorResponse(response, 2, 'Not connected to the emulator.');
    try {
      if (command === 'rasterkick/screen') {
        const f = await session.display();
        if (isPngFrame(f)) {
          response.body = {
            png: f.png.toString('base64'),
            width: f.width,
            height: f.height,
            running: session.isRunning,
          };
          this.sendResponse(response);
          return;
        }
        response.body = {
          width: f.width,
          height: f.height,
          innerX: f.innerX,
          innerY: f.innerY,
          innerWidth: f.innerWidth,
          innerHeight: f.innerHeight,
          pixels: Buffer.from(f.pixels).toString('base64'),
          palette: f.palette,
          running: session.isRunning,
        };
      } else if (command === 'rasterkick/vic') {
        const io = await session.readMemory(0xd000, 0x2f, 'io');
        const dd00 = (await session.readMemory(0xdd00, 1, 'io'))[0] ?? 3;
        const bankBase = (3 - (dd00 & 3)) * 0x4000;
        const ram = await session.readMemory(bankBase, 0x4000, 'ram');
        const vic = decodeVic(io, dd00, (a) => ram[a - bankBase] ?? 0);
        const screen = ram.subarray(vic.screenAddress - bankBase, vic.screenAddress - bankBase + 1000);
        response.body = { vic, text: screenText(screen, vic.lowercase), running: session.isRunning };
      } else if (command === 'rasterkick/runUntil') {
        response.body = await this.runUntil(
          session,
          (args ?? {}) as { address?: string; rasterLine?: number; timeoutMs?: number },
        );
      } else if (command === 'rasterkick/measure') {
        response.body = await this.measure(session, (args ?? {}) as { from: string; to: string });
      } else {
        return super.customRequest(command, response, args);
      }
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  /**
   * Runs until an address/label or a raster line, with a temporary breakpoint (agents'
   * rk_run_until). The stop is reported to VS Code like any other.
   */
  private async runUntil(
    session: DebugBackend,
    a: { address?: string; rasterLine?: number; timeoutMs?: number },
  ): Promise<{ stopped: boolean; pc?: string; reason?: string }> {
    // Off the raster line we may be stopped on first, before the new breakpoint exists.
    if (!session.isRunning) await this.leaveRasterLine();
    let id: number;
    if (a.rasterLine !== undefined) {
      if (session.setRasterBreakpoint) id = (await session.setRasterBreakpoint(a.rasterLine)).id;
      else
        id = (
          await session.setCheckpoint(
            { start: 0, end: 0xffff, op: CpOp.exec },
            `RL == $${a.rasterLine.toString(16)}`,
          )
        ).id;
    } else {
      const address = a.address ? parseAddressExpression(a.address, this.labelAddress) : undefined;
      if (address === undefined) throw new Error(`"${a.address ?? ''}" is not a label or an address`);
      id = (await session.setCheckpoint({ start: address, op: CpOp.exec })).id;
    }
    try {
      this.memory = undefined;
      // Resume first, then wait: a stop with nobody waiting is kept for waitForStop, while
      // waiting first could pick up an older stop.
      if (!session.isRunning) await session.resume();
      const s = await session.waitForStop(a.timeoutMs ?? 10_000).catch(() => undefined);
      return s ? { stopped: true, pc: `$${hex4(s.pc)}`, reason: s.reason } : { stopped: false };
    } finally {
      await session.deleteCheckpoint(id).catch(() => undefined);
    }
  }

  /**
   * Cycles from one label to another (agents' rk_measure). RetroDebugger counts cycles; for VICE
   * the raster position gives them (exact for spans shorter than a frame, the IRQ case).
   */
  private async measure(
    session: DebugBackend,
    a: { from: string; to: string },
  ): Promise<Record<string, unknown>> {
    const from = parseAddressExpression(a.from, this.labelAddress);
    const to = parseAddressExpression(a.to, this.labelAddress);
    if (from === undefined || to === undefined) throw new Error('from and to must be labels or addresses');
    const video = this.args?.video ?? 'ntsc';
    const perLine = video === 'pal' ? 63 : 65;
    const lines = video === 'pal' ? 312 : 263;
    const position = async (): Promise<number> => {
      const r = await session.readRegisters();
      return (r.LIN ?? 0) * perLine + (r.CYC ?? 0);
    };
    const counter = async (): Promise<number | undefined> => (session.cycles ? session.cycles() : undefined);
    const runTo = async (address: number): Promise<void> => {
      const { id } = await session.setCheckpoint({ start: address, op: CpOp.exec });
      try {
        if (!session.isRunning) await session.resume();
        await session.waitForStop(10_000);
      } finally {
        await session.deleteCheckpoint(id).catch(() => undefined);
      }
    };
    this.driving = true;
    try {
      if (!session.isRunning) await this.leaveRasterLine();
      await runTo(from);
      const p0 = await position();
      const c0 = await counter();
      await session.stepInstruction(); // leave `from`, so a loop back to it is not mistaken for `to`
      await runTo(to);
      const p1 = await position();
      const c1 = await counter();
      const frame = perLine * lines;
      const cycles = c0 !== undefined && c1 !== undefined ? c1 - c0 : (p1 - p0 + frame) % frame;
      this.memory = undefined;
      return {
        from: a.from,
        to: a.to,
        cycles,
        method: c0 !== undefined ? 'cycle counter' : 'raster position (valid below one frame)',
        video,
        frameCycles: frame,
        percentOfFrame: Math.round((cycles / frame) * 1000) / 10,
        rasterLines: Math.round((cycles / perLine) * 10) / 10,
        note: 'Measured on the running machine: badlines and sprite DMA are included.',
      };
    } finally {
      this.driving = false;
      const pc = (await session.readRegisters()).PC ?? 0;
      this.reportStop({ pc, reason: 'breakpoint' });
    }
  }

  // ── memory and disassembly ────────────────────────────────────────────────────────────

  protected override async readMemoryRequest(
    response: DebugProtocol.ReadMemoryResponse,
    args: DebugProtocol.ReadMemoryArguments,
  ): Promise<void> {
    const start = parseInt(args.memoryReference, 16) + (args.offset ?? 0);
    if (Number.isNaN(start) || start < 0 || start > 0xffff) {
      response.body = { address: args.memoryReference, unreadableBytes: args.count };
      return this.sendResponse(response);
    }
    const count = Math.min(args.count, 0x10000 - start);
    try {
      const m = await this.mem();
      response.body = {
        address: `0x${hex4(start)}`,
        data: m.subarray(start, start + count).toString('base64'),
        unreadableBytes: args.count - count,
      };
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  protected override async writeMemoryRequest(
    response: DebugProtocol.WriteMemoryResponse,
    args: DebugProtocol.WriteMemoryArguments,
  ): Promise<void> {
    const start = parseInt(args.memoryReference, 16) + (args.offset ?? 0);
    const data = Buffer.from(args.data, 'base64').subarray(0, Math.max(0, 0x10000 - start));
    try {
      await this.session?.writeMemory(start, data);
      this.memory = undefined;
      response.body = { bytesWritten: data.length };
      this.sendResponse(response);
      this.sendEvent({
        event: 'memory',
        seq: 0,
        type: 'event',
        body: { memoryReference: args.memoryReference, offset: args.offset ?? 0, count: data.length },
      } as DebugProtocol.MemoryEvent);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  protected override async disassembleRequest(
    response: DebugProtocol.DisassembleResponse,
    args: DebugProtocol.DisassembleArguments,
  ): Promise<void> {
    try {
      const m = await this.mem();
      const read = (a: number): number => m[a & 0xffff] ?? 0;
      const base = (parseInt(args.memoryReference, 16) + (args.offset ?? 0)) & 0xffff;
      const offset = args.instructionOffset ?? 0;
      const starts = this.instructionStarts(base, offset, args.instructionCount, read);
      const instructions: DebugProtocol.DisassembledInstruction[] = starts.map((address) => {
        if (address < 0 || address > 0xffff) {
          return {
            address: `0x${hex4(Math.max(0, Math.min(address, 0xffff)))}`,
            instruction: '',
            presentationHint: 'invalid',
          };
        }
        const ins = decode(address, read);
        const r = this.rangeAt(address);
        const target = ins.target !== undefined ? this.symbolFor(ins.target) : undefined;
        const d: DebugProtocol.DisassembledInstruction = {
          address: `0x${hex4(address)}`,
          instructionBytes: ins.bytes.map(hex2).join(' '),
          instruction: target && !target.includes('+') ? `${ins.text}  ; ${target}` : ins.text,
        };
        const symbol = this.c64Labels.find((l) => l.address === address)?.name;
        if (symbol) d.symbol = symbol;
        if (r && r.start === address) {
          const src = this.sourceOf(r);
          if (src) {
            d.location = src;
            d.line = r.line1;
            d.column = r.col1;
          }
        }
        return d;
      });
      response.body = { instructions };
      this.sendResponse(response);
    } catch (e) {
      this.sendErrorResponse(response, 3, (e as Error).message);
    }
  }

  /**
   * Addresses of `count` instructions starting `offset` instructions from `base`. 6502
   * instructions vary in length, so going backwards uses the source map's statement starts
   * where there are any, and otherwise decodes forward from candidate starts until one lands
   * exactly on `base`.
   */
  private instructionStarts(
    base: number,
    offset: number,
    count: number,
    read: (a: number) => number,
  ): number[] {
    const before: number[] = [];
    if (offset < 0) {
      const need = -offset;
      let found: number[] | undefined;
      for (let back = need * 3; back >= need && !found; back--) {
        const seq: number[] = [];
        let at = base - back;
        while (at < base) {
          seq.push(at);
          at += decode(at & 0xffff, read).opcode.length;
        }
        if (at === base && seq.length >= need) found = seq.slice(-need);
      }
      before.push(...(found ?? Array.from({ length: need }, (_, i) => base - need + i)));
    }
    const out = [...before];
    let at = base;
    if (offset > 0) for (let i = 0; i < offset; i++) at += decode(at & 0xffff, read).opcode.length;
    while (out.length < count) {
      out.push(at);
      at += at >= 0 && at <= 0xffff ? decode(at, read).opcode.length : 1;
    }
    return out.slice(0, count);
  }
}
