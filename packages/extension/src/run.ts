import * as vscode from 'vscode';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import {
  SourceMap,
  expandTemplate,
  labelsOnly,
  launch,
  parseAddress,
  parseDebugDump,
  renderRdBreakpoints,
  retroDebuggerArgs,
  viceArgs,
  type AutostartMode,
  type LaunchedProcess,
  type Project,
  type RdBreakpoint,
  type RetroDebuggerStart,
} from '@rasterkick/core';
import type { BuildOutcome, BuildService } from './build';
import { pathSetting, settings, strings, type RunTarget } from './config';
import { projectRunTarget, projectVideo, resolveProject } from './project';
import { MissingToolError, reportMissingTool, type Toolchain } from './toolchain';
import type { UltimateService } from './ultimate';

/**
 * Runs builds in an emulator (D1). Keeps a handle to each VICE it starts (per project) so it
 * can replace exactly that one; it never touches emulators it did not start.
 */
const RUN_TARGET_NAME = {
  vice: 'VICE',
  retrodebugger: 'RetroDebugger',
  ultimate: 'Ultimate',
  custom: 'custom target',
};

export class RunService implements vscode.Disposable {
  private readonly viceByProject = new Map<string, LaunchedProcess>();
  private readonly onDidRunEmitter = new vscode.EventEmitter<{
    target: string;
    prg?: string;
    stopped?: number;
  }>();
  /** Fires when a run starts (target, prg) or emulators are stopped (stopped = how many). */
  readonly onDidRun = this.onDidRunEmitter.event;

  constructor(
    private readonly toolchain: Toolchain,
    private readonly builds: BuildService,
    private readonly output: vscode.OutputChannel,
    private readonly ultimate: UltimateService,
  ) {}

  /** Build the active project, then run it (Ctrl+F5). */
  async buildAndRun(target?: RunTarget): Promise<void> {
    const project = resolveProject();
    if (!project) return;
    const outcome = await this.builds.build(project);
    if (!outcome) return;
    if (!outcome.result.ok) {
      const pick = await vscode.window.showErrorMessage(
        `RasterKick: build failed with ${outcome.result.problems.length} problem(s).`,
        'Show Problems',
      );
      if (pick) await vscode.commands.executeCommand('workbench.actions.view.problems');
      return;
    }
    await this.run(outcome, target);
  }

  /** Run the last successful build of the active project; builds first if there is none. */
  async runLast(target?: RunTarget): Promise<void> {
    const project = resolveProject();
    if (!project) return;
    const last = this.builds.last(project);
    if (last?.result.ok && last.result.prg) await this.run(last, target);
    else await this.buildAndRun(target);
  }

  async run(outcome: BuildOutcome, target?: RunTarget): Promise<void> {
    const chosen = target ?? projectRunTarget(outcome.project);
    try {
      if (chosen === 'vice') await this.runVice(outcome);
      else if (chosen === 'retrodebugger') await this.runRetroDebugger(outcome);
      else if (chosen === 'ultimate') await this.ultimate.send(outcome);
      else await this.runCustom(outcome);
      this.onDidRunEmitter.fire({ target: RUN_TARGET_NAME[chosen], prg: outcome.result.prg });
    } catch (e) {
      if (e instanceof MissingToolError) await reportMissingTool(e);
      else
        void vscode.window.showErrorMessage(
          `RasterKick: could not start the emulator: ${(e as Error).message}`,
        );
    }
  }

  /** Stops the emulators RasterKick started (only those). */
  stopAll(): number {
    // kill() checks the whole process group itself: the wrapper script may have exited while
    // the emulator lives on, so do not filter on isRunning() here.
    const n = this.viceByProject.size;
    for (const p of this.viceByProject.values()) p.kill();
    this.viceByProject.clear();
    if (n > 0) this.onDidRunEmitter.fire({ target: 'VICE', stopped: n });
    return n;
  }

  /** True while an emulator RasterKick started is still alive. */
  isRunning(): boolean {
    return [...this.viceByProject.values()].some((p) => p.isRunning());
  }

  private async runVice({ project, result }: BuildOutcome): Promise<void> {
    const x64sc = this.toolchain.require('x64sc');
    const prg = requirePrg(result.prg);
    const cfg = settings();

    const previous = this.viceByProject.get(project.dir);
    if (previous && cfg.get<boolean>('vice.replaceRunning', true)) {
      const wasRunning = previous.isRunning();
      previous.kill();
      if (wasRunning) await Promise.race([previous.exited, delay(3000)]);
    }

    let monCommands: string | undefined;
    if (cfg.get<boolean>('vice.loadLabels', true) && result.vs) {
      monCommands = join(dirname(prg), `${stem(prg)}.labels.vs`);
      await writeFile(monCommands, labelsOnly(await readFile(result.vs, 'utf8')), 'utf8');
    }

    const args = viceArgs({
      x64sc,
      prg,
      video: projectVideo(project),
      autostartMode: cfg.get<AutostartMode>('vice.autostartMode', 'inject'),
      warpOnLoad: cfg.get<boolean>('vice.warpOnLoad', true),
      jamAction: cfg.get<number>('vice.jamAction', 2),
      monCommands,
      logFile: `${prg}-vice.log`,
      extraArgs: strings('vice.args'),
    });
    this.output.appendLine(`▶ VICE: ${[x64sc, ...args].map(quoteForLog).join(' ')}`);
    const proc = launch(x64sc, args, { cwd: project.dir });
    this.viceByProject.set(project.dir, proc);
    void proc.exited.then((code) => {
      if (code !== 0 && code !== null)
        this.output.appendLine(`VICE exited with code ${code} (log: ${prg}-vice.log)`);
    });
  }

  private async runRetroDebugger({ project, result }: BuildOutcome): Promise<void> {
    const exe = this.toolchain.require('retrodebugger');
    const prg = requirePrg(result.prg);
    const cfg = settings();

    if (cfg.get<string>('retrodebugger.mode') === 'live') {
      void vscode.window.showInformationMessage(
        'RasterKick: RetroDebugger live mode (VS Code debugger over WebSocket) arrives in M3. Launching in launch-only mode.',
      );
    }

    const map = result.dbg ? await loadSourceMap(result.dbg) : undefined;
    let breakpointsFile: string | undefined;
    if (cfg.get<boolean>('retrodebugger.syncBreakpoints', true) && map) {
      const entries = collectBreakpoints(map);
      if (entries.length > 0) {
        breakpointsFile = join(dirname(prg), `${stem(prg)}.breakpoints.txt`);
        await writeFile(breakpointsFile, renderRdBreakpoints(entries), 'utf8');
      }
    }

    const start = cfg.get<RetroDebuggerStart>('retrodebugger.start', 'autojmp');
    const jmpAddress =
      start === 'jmp' ? resolveAddress(cfg.get<string>('retrodebugger.jmpAddress', ''), map) : undefined;
    if (start === 'jmp' && jmpAddress === undefined) {
      void vscode.window.showWarningMessage(
        'RasterKick: rasterkick.retrodebugger.jmpAddress is not a valid address or known label; using autojmp.',
      );
    }

    const layouts = cfg.get<string>('retrodebugger.layoutsFile', '');
    const args = retroDebuggerArgs({
      exe,
      prg,
      debugInfo: cfg.get<boolean>('retrodebugger.loadDebugInfo', true) ? result.dbg : undefined,
      symbols: cfg.get<boolean>('retrodebugger.loadSymbols', true) ? result.vs : undefined,
      breakpointsFile,
      layoutsFile: layouts ? substituteWorkspace(layouts, project) : undefined,
      machine: cfg.get<'c64' | 'c64u'>('retrodebugger.machine', 'c64'),
      usePass: cfg.get<boolean>('retrodebugger.usePass', true),
      waitMs: cfg.get<number>('retrodebugger.wait', 500),
      start: start === 'jmp' && jmpAddress === undefined ? 'autojmp' : start,
      jmpAddress,
      unpause: cfg.get<boolean>('retrodebugger.unpause', true),
      extraArgs: strings('retrodebugger.args'),
    });
    this.output.appendLine(`▶ RetroDebugger: ${[exe, ...args].map(quoteForLog).join(' ')}`);
    // With -pass the process hands its arguments to the running instance and exits at once.
    launch(exe, args, { cwd: project.dir, onOutput: (t) => this.output.append(t) });
  }

  private async runCustom({ project, result }: BuildOutcome): Promise<void> {
    const command = pathSetting('custom.command');
    if (!command) {
      const pick = await vscode.window.showErrorMessage(
        'RasterKick: run target is "custom" but rasterkick.custom.command is empty.',
        'Open Settings',
      );
      if (pick) await vscode.commands.executeCommand('workbench.action.openSettings', 'rasterkick.custom');
      return;
    }
    const args = expandTemplate(strings('custom.args'), {
      prg: requirePrg(result.prg),
      dbg: result.dbg,
      vs: result.vs,
      projectDir: project.dir,
      video: projectVideo(project),
    });
    this.output.appendLine(`▶ ${[command, ...args].map(quoteForLog).join(' ')}`);
    launch(command, args, { cwd: project.dir, onOutput: (t) => this.output.append(t) });
  }

  dispose(): void {
    // Emulators keep running when VS Code closes; they are the user's windows now.
    this.viceByProject.clear();
  }
}

function requirePrg(prg: string | undefined): string {
  if (!prg) throw new Error('the build produced no .prg file');
  return prg;
}

function stem(path: string): string {
  return basename(path, extname(path));
}

async function loadSourceMap(dbg: string): Promise<SourceMap | undefined> {
  try {
    return new SourceMap(parseDebugDump(await readFile(dbg, 'utf8')));
  } catch {
    return undefined;
  }
}

/** Gutter breakpoints in this build's sources plus `.break` directives, as RetroDebugger entries. */
function collectBreakpoints(map: SourceMap): RdBreakpoint[] {
  // Segments with a `dest` (e.g. DISKDRIVE) run on another CPU; their addresses are not C64 ones.
  const offC64 = new Set(map.info.segments.filter((s) => s.dest !== '').map((s) => s.name));
  const entries: RdBreakpoint[] = map.info.breakpoints
    .filter((b) => !offC64.has(b.segment))
    .map((b) => ({ kind: 'pc', address: b.address }));
  for (const bp of vscode.debug.breakpoints) {
    if (!bp.enabled || !(bp instanceof vscode.SourceBreakpoint)) continue;
    for (const r of map.findByLine(bp.location.uri.fsPath, bp.location.range.start.line + 1)) {
      if (!offC64.has(r.segment)) entries.push({ kind: 'pc', address: r.start });
    }
  }
  return entries;
}

function resolveAddress(text: string, map: SourceMap | undefined): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  try {
    return parseAddress(t);
  } catch {
    return map?.label(t)?.address;
  }
}

function substituteWorkspace(value: string, project: Project): string {
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(project.main));
  return value
    .replace(/\$\{workspaceFolder\}/g, folder?.uri.fsPath ?? project.dir)
    .replace(/\$\{projectDir\}/g, project.dir);
}

function quoteForLog(arg: string): string {
  return /[\s"']/.test(arg) ? JSON.stringify(arg) : arg;
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
