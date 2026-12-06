/**
 * Command lines for running a build (D1): VICE, RetroDebugger (launch-only mode, M1) and a
 * custom command. Everything is an argument array; nothing goes through a shell, so paths
 * with spaces ("Retro Debugger.app") need no quoting.
 */
import type { VideoStandard } from '../c64/timing';

// ── VICE ────────────────────────────────────────────────────────────────────────────────

export type AutostartMode = 'inject' | 'virtualfs' | 'disk';

const AUTOSTART_MODE: Record<AutostartMode, string> = { virtualfs: '0', inject: '1', disk: '2' };

export interface ViceRunRequest {
  readonly x64sc: string;
  /** Program to autostart. Empty: start VICE without one (the debugger autostarts over the monitor). */
  readonly prg: string;
  readonly video: VideoStandard;
  readonly autostartMode: AutostartMode;
  readonly warpOnLoad: boolean;
  /** VICE -jamaction: 0 ask, 1 continue, 2 monitor, 3 reset, 4 power cycle, 5 quit. */
  readonly jamAction: number;
  /** Monitor command file (labels) to preload. */
  readonly monCommands?: string;
  readonly logFile?: string;
  /** Debugging: open the binary monitor on 127.0.0.1:<port> and turn the text monitor off. */
  readonly binaryMonitorPort?: number;
  readonly extraArgs?: readonly string[];
}

export function viceArgs(req: ViceRunRequest): string[] {
  const args = [`-${req.video}`, '-autostartprgmode', AUTOSTART_MODE[req.autostartMode]];
  if (req.warpOnLoad) args.push('-autostart-warp');
  args.push('-jamaction', String(req.jamAction));
  if (req.monCommands) args.push('-moncommands', req.monCommands);
  if (req.logFile) args.push('-logfile', req.logFile);
  if (req.binaryMonitorPort !== undefined) {
    // +remotemonitor: the text monitor's port (6510) also clashes with the -mcpserver VICE fork.
    args.push(
      '-binarymonitor',
      '-binarymonitoraddress',
      `ip4://127.0.0.1:${req.binaryMonitorPort}`,
      '+remotemonitor',
    );
  }
  args.push(...(req.extraArgs ?? []));
  if (req.prg) args.push('-autostart', req.prg);
  return args;
}

/**
 * Keeps only the label lines (`al C:080e .start`) of a KickAss `-vicesymbols` file. Used for
 * plain Run, where the `break`/`watch` lines would stop the program in VICE's monitor.
 */
export function labelsOnly(viceSymbols: string): string {
  return viceSymbols
    .split(/\r?\n/)
    .filter((l) => /^al\s/i.test(l.trim()))
    .join('\n')
    .concat('\n');
}

// ── RetroDebugger (launch-only mode) ────────────────────────────────────────────────────

export type RetroDebuggerStart = 'autojmp' | 'alwaysjmp' | 'jmp' | 'none';

export interface RetroDebuggerRunRequest {
  readonly exe: string;
  readonly prg: string;
  /** KickAss -debugdump file: source-level view inside RetroDebugger. */
  readonly debugInfo?: string;
  /** VICE-format labels (.vs). */
  readonly symbols?: string;
  readonly breakpointsFile?: string;
  readonly layoutsFile?: string;
  readonly machine: 'c64' | 'c64u';
  /** Send to an already-running instance (spike S4: verified on macOS, 2026-12-05). */
  readonly usePass: boolean;
  readonly waitMs: number;
  readonly start: RetroDebuggerStart;
  /** For start = 'jmp': `$0810`, `0x0810` or decimal. */
  readonly jmpAddress?: number;
  readonly unpause: boolean;
  readonly extraArgs?: readonly string[];
}

export function retroDebuggerArgs(req: RetroDebuggerRunRequest): string[] {
  const args: string[] = [];
  if (req.usePass) args.push('-pass');
  args.push(req.machine === 'c64u' ? '-c64u' : '-c64');
  if (req.waitMs > 0) args.push('-wait', String(req.waitMs));
  args.push('-prg', req.prg);
  if (req.debugInfo) args.push('-debuginfo', req.debugInfo);
  if (req.symbols) args.push('-symbols', req.symbols);
  if (req.breakpointsFile) args.push('-breakpoints', req.breakpointsFile);
  if (req.layoutsFile) args.push('--layouts-file', req.layoutsFile);
  if (req.start === 'autojmp') args.push('-autojmp');
  else if (req.start === 'alwaysjmp') args.push('-alwaysjmp');
  else if (req.start === 'jmp' && req.jmpAddress !== undefined) args.push('-jmp', hex4(req.jmpAddress, '$'));
  if (req.unpause) args.push('-unpause');
  args.push(...(req.extraArgs ?? []));
  return args;
}

function hex4(n: number, prefix = ''): string {
  return prefix + n.toString(16).toUpperCase().padStart(4, '0');
}

/** One entry of a RetroDebugger / C64 Debugger breakpoints file. */
export type RdBreakpoint =
  | { readonly kind: 'pc'; readonly address: number }
  | { readonly kind: 'raster'; readonly line: number }
  | {
      readonly kind: 'mem';
      readonly address: number;
      readonly op: '==' | '!=' | '<' | '<=' | '>' | '>=';
      readonly value: number;
    };

/**
 * Renders a breakpoints file (format from RetroDebugger's docs: `break 3FFF`,
 * `breakraster 40`, `breakmem D018<=FF`; hex without prefix). Duplicates are dropped.
 */
export function renderRdBreakpoints(entries: readonly RdBreakpoint[]): string {
  const lines = new Set<string>();
  for (const e of entries) {
    if (e.kind === 'pc') lines.add(`break ${hex4(e.address)}`);
    else if (e.kind === 'raster') lines.add(`breakraster ${e.line.toString(16).toUpperCase()}`);
    else
      lines.add(`breakmem ${hex4(e.address)}${e.op}${e.value.toString(16).toUpperCase().padStart(2, '0')}`);
  }
  return [...lines].join('\n').concat(lines.size ? '\n' : '');
}

// ── Custom command ──────────────────────────────────────────────────────────────────────

export interface TemplateVars {
  readonly prg: string;
  readonly dbg?: string;
  readonly vs?: string;
  readonly projectDir: string;
  readonly video: VideoStandard;
}

/** Replaces `${prg}`, `${dbg}`, `${vs}`, `${projectDir}`, `${video}` in each argument. Unknown variables stay as-is. */
export function expandTemplate(args: readonly string[], vars: TemplateVars): string[] {
  const table: Record<string, string | undefined> = {
    prg: vars.prg,
    dbg: vars.dbg,
    vs: vars.vs,
    projectDir: vars.projectDir,
    video: vars.video,
  };
  return args.map((a) => a.replace(/\$\{(\w+)\}/g, (whole, name: string) => table[name] ?? whole));
}
