import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import {
  ALL_TOOLS,
  defaultDiscoverContext,
  isQuarantined,
  normalizeToolPath,
  osKey,
  probeTool,
  readSharedConfigSync,
  setPerOs,
  sharedConfigPath,
  type OsKey,
  type PerOs,
  type ProbeResult,
  type ToolKey,
} from '@rasterkick/core';
import { settings, TOOL_LABEL, TOOL_SETTING, toolSettings } from '../config';
import type { Toolchain } from '../toolchain';
import type { FromWebview, Scope, SetupState, ToolRow, ToWebview } from './protocol';

/** Non-path settings the panel edits (keys without the `rasterkick.` prefix). */
const PANEL_SETTINGS = [
  'run.target',
  'debug.backend',
  'video.standard',
  'build.outDir',
  'build.debugArtifacts',
  'kickass.args',
  'kickass.libdirs',
  'kickass.defines',
  'vice.autostartMode',
  'vice.warpOnLoad',
  'vice.jamAction',
  'vice.loadLabels',
  'vice.replaceRunning',
  'vice.args',
  'retrodebugger.mode',
  'retrodebugger.machine',
  'retrodebugger.usePass',
  'retrodebugger.wait',
  'retrodebugger.start',
  'retrodebugger.jmpAddress',
  'retrodebugger.unpause',
  'retrodebugger.loadDebugInfo',
  'retrodebugger.loadSymbols',
  'retrodebugger.syncBreakpoints',
  'retrodebugger.layoutsFile',
  'retrodebugger.args',
  'custom.args',
  'ultimate.host',
  'ultimate.runAfterUpload',
] as const;

const PANEL_TOOLS: readonly ToolKey[] = ALL_TOOLS.filter((k) => TOOL_SETTING[k] !== undefined);
const REQUIRED = new Set<ToolKey>(['java', 'kickass_jar']);
const WHAT_FOR: Partial<Record<ToolKey, string>> = {
  java: 'Runs Kick Assembler (Java 8+)',
  kickass_jar: 'Assembles your code',
  x64sc: 'Run and debug in VICE',
  retrodebugger: 'Run in RetroDebugger (source view, raster breakpoints)',
  c1541: 'Disk images',
  petcat: 'BASIC listings',
  exomizer: 'Packing after a build',
};

/**
 * Setup panel (H2): every path and run option on one page, with auto-detection, live checks,
 * file pickers that understand macOS app bundles, per-OS paths and a User/Workspace switch.
 * It edits the normal `rasterkick.*` settings, so Settings Sync and settings.json keep working.
 */
export class SetupPanel implements vscode.Disposable {
  static current: SetupPanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];
  private scope: Scope = 'user';
  private readonly probes = new Map<string, Promise<ProbeResult & { quarantined: boolean }>>();
  private readonly probed = new Map<string, ProbeResult & { quarantined: boolean }>();

  static show(context: vscode.ExtensionContext, toolchain: Toolchain): void {
    if (SetupPanel.current) {
      SetupPanel.current.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'rasterkick.setup',
      'RasterKick Setup',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')],
      },
    );
    SetupPanel.current = new SetupPanel(panel, context, toolchain);
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    private readonly toolchain: Toolchain,
  ) {
    panel.webview.html = this.html();
    this.disposables.push(
      panel.onDidDispose(() => this.dispose()),
      panel.webview.onDidReceiveMessage((m: FromWebview) => void this.onMessage(m)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('rasterkick')) {
          this.toolchain.invalidate();
          void this.push();
        }
      }),
    );
  }

  private target(): vscode.ConfigurationTarget {
    return this.scope === 'workspace' && vscode.workspace.workspaceFolders?.length
      ? vscode.ConfigurationTarget.Workspace
      : vscode.ConfigurationTarget.Global;
  }

  private cfg(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration('rasterkick');
  }

  private async onMessage(m: FromWebview): Promise<void> {
    switch (m.type) {
      case 'ready':
        await this.push();
        return;
      case 'scope':
        this.scope = m.scope;
        await this.push();
        return;
      case 'set':
        await this.cfg().update(m.key, m.value, this.target());
        return;
      case 'setPath':
        await this.setPath(m.tool, m.os, m.value);
        return;
      case 'useCandidate':
        await this.setPath(m.tool, osKey(), m.path);
        return;
      case 'resetTool': {
        const setting = TOOL_SETTING[m.tool];
        if (setting) await this.cfg().update(setting, undefined, this.target());
        return;
      }
      case 'browse':
        await this.browse(m.tool);
        return;
      case 'detect':
        this.probes.clear();
        this.probed.clear();
        this.toolchain.invalidate();
        await this.push();
        return;
      case 'command':
        await vscode.commands.executeCommand(m.id, ...(m.args ?? []));
        return;
    }
  }

  private async browse(tool: ToolKey): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      title: `Choose ${TOOL_LABEL[tool]}`,
      canSelectFiles: true,
      canSelectFolders: process.platform === 'darwin',
      canSelectMany: false,
      filters: tool === 'kickass_jar' ? { 'Kick Assembler': ['jar'] } : undefined,
    });
    const path = picked?.[0]?.fsPath;
    if (!path) return;
    const ctx = defaultDiscoverContext(toolSettings(), readSharedConfigSync());
    await this.setPath(tool, osKey(), normalizeToolPath(tool, path, ctx));
  }

  /** Writes one OS slot of a path setting, collapsing to a plain string when only this OS is set. */
  private async setPath(tool: ToolKey, os: OsKey, value: string): Promise<void> {
    const setting = TOOL_SETTING[tool];
    if (!setting) return;
    const raw = this.cfg().inspect<PerOs<string>>(setting);
    const current =
      this.target() === vscode.ConfigurationTarget.Workspace ? raw?.workspaceValue : raw?.globalValue;
    const next = setPerOs(current, os, value);
    await this.cfg().update(setting, next, this.target());
  }

  private probe(key: ToolKey, path: string): void {
    const id = `${key}\u0000${path}`;
    if (this.probes.has(id)) return;
    const java = this.toolchain.find('java')?.path;
    const p = Promise.all([probeTool(key, path, java), isQuarantined(path)]).then(([r, q]) => ({
      ...r,
      quarantined: q,
    }));
    this.probes.set(id, p);
    void p.then((r) => {
      this.probed.set(id, r);
      void this.push();
    });
  }

  private state(): SetupState {
    const cfg = this.cfg();
    const tools: ToolRow[] = PANEL_TOOLS.map((key) => {
      const setting = TOOL_SETTING[key] ?? '';
      const value = cfg.get<PerOs<string>>(setting);
      const plain = typeof value === 'string';
      const values: Partial<Record<OsKey, string>> =
        typeof value === 'string' ? (value ? { [osKey()]: value } : {}) : { ...(value ?? {}) };
      const all = this.toolchain.candidates(key);
      const chosen = all[0];
      let current: ToolRow['current'];
      if (chosen) {
        const done = this.probed.get(`${key}\u0000${chosen.path}`);
        if (!done) this.probe(key, chosen.path);
        current = {
          path: chosen.path,
          source: chosen.source,
          version: done?.version,
          problem: done && !done.ok ? done.problem : undefined,
          quarantined: done?.quarantined,
          flavour: done?.details?.flavour,
          probing: !done,
        };
      }
      return {
        key,
        label: TOOL_LABEL[key],
        whatFor: WHAT_FOR[key] ?? '',
        setting,
        required: REQUIRED.has(key),
        values,
        plain,
        current,
        alternatives: all.slice(1).map((c) => ({ path: c.path, source: c.source })),
      };
    });
    const values: Record<string, unknown> = {};
    const workspaceOverrides: string[] = [];
    for (const key of [...PANEL_SETTINGS, ...tools.map((t) => t.setting)]) {
      values[key] = cfg.get(key);
      if (cfg.inspect(key)?.workspaceValue !== undefined) workspaceOverrides.push(key);
    }
    return {
      os: osKey(),
      scope: this.scope,
      hasWorkspace: Boolean(vscode.workspace.workspaceFolders?.length),
      tools,
      values,
      workspaceOverrides,
      sharedConfigPath: sharedConfigPath(),
    };
  }

  private async push(): Promise<void> {
    const msg: ToWebview = { type: 'state', state: this.state() };
    await this.panel.webview.postMessage(msg);
  }

  private html(): string {
    const webview = this.panel.webview;
    const base = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(base, 'setup.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(base, 'setup.css'));
    const codicons = webview.asWebviewUri(vscode.Uri.joinPath(base, 'codicon.css'));
    const nonce = randomBytes(16).toString('base64');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${codicons.toString()}" id="vscode-codicon-stylesheet">
<link rel="stylesheet" href="${style.toString()}">
<title>RasterKick Setup</title>
</head>
<body>
${
  settings().get<boolean>('ui.retro', true)
    ? `<canvas id="rk-banner" class="rk-banner" role="img" aria-label="RasterKick Setup" data-subtitle="Setup ${this.context.extension.packageJSON.version as string}"></canvas>`
    : ''
}
<main id="app"><p class="muted">Loading…</p></main>
<script type="module" nonce="${nonce}" src="${script.toString()}"></script>
</body>
</html>`;
  }

  dispose(): void {
    SetupPanel.current = undefined;
    this.panel.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
