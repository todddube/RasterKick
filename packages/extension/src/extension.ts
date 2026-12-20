import * as vscode from 'vscode';
import { runDemo } from './demo';
import { ActionsViewProvider } from './views/actionsView';
import { ActivityLog } from './views/activityLog';
import { ActivityViewProvider, collectActivity } from './views/activityView';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { PROJECT_FILE, type ToolKey } from '@rasterkick/core';
import { AgentLog } from './ai/agentLog';
import { configureAgents, stableMcpScript } from './ai/agents';
import { BridgeServer } from './ai/bridgeServer';
import { DebugTools, DebugWatcher } from './ai/debugTools';
import { installSkills } from './ai/skills';
import { explainDebugState, offerCrashHelp } from './ai/explainDebug';
import { FixWithAgentProvider, fixWithAgent } from './ai/fixWithAgent';
import { BuildService } from './build';
import {
  DEBUG_TYPE,
  RasterKickDebugAdapterFactory,
  RasterKickDebugConfigurationProvider,
} from './debug/debugProvider';
import { settings } from './config';
import { openDocs } from './docs';
import { chooseToolPath, runDoctor } from './doctor';
import { importSettings } from './importSettings';
import { addPostBuildStep } from './postBuildCommand';
import { startLanguageClient } from './language/client';
import { LiveCheck } from './language/liveCheck';
import { projectOutDir, projectVideo, resolveProject } from './project';
import { RunService } from './run';
import { StatusBar, showMenu, toggleVideoStandard } from './statusBar';
import { SetupPanel } from './setup/setupPanel';
import { RasterKickTaskProvider } from './tasks';
import { C64ViewProvider } from './views/c64View';
import { MemoryMapPanel } from './views/memoryMap';
import { UltimateService } from './ultimate';
import { Toolchain } from './toolchain';

/**
 * RasterKick extension entry point. M1: build (task + Problems), run in VICE / RetroDebugger /
 * custom, Doctor, status bar switches, settings import. See spec/03-roadmap.md.
 */

/** Exposed to tests and other extensions via `vscode.extensions.getExtension(...).exports`. */
export interface RasterKickApi {
  readonly version: string;
  readonly builds: BuildService;
  readonly activity: ActivityLog;
}

export function activate(context: vscode.ExtensionContext): RasterKickApi {
  const version = String(context.extension.packageJSON.version ?? '0.0.0');
  const output = vscode.window.createOutputChannel('RasterKick');
  output.appendLine(`RasterKick ${version} activated.`);

  const toolchain = new Toolchain();
  const builds = new BuildService(toolchain, output);
  const ultimate = new UltimateService(context.secrets, output);
  const runs = new RunService(toolchain, builds, output, ultimate);
  const statusBar = new StatusBar();

  const command = (id: string, fn: (...args: never[]) => unknown): vscode.Disposable =>
    vscode.commands.registerCommand(id, async (...args: never[]) => {
      try {
        await fn(...args);
      } catch (e) {
        output.appendLine(`✘ ${id}: ${(e as Error).stack ?? String(e)}`);
        void vscode.window.showErrorMessage(`RasterKick: ${(e as Error).message}`);
      }
    });

  const actionsView = new ActionsViewProvider(builds);
  const activity = new ActivityLog();
  const activityView = new ActivityViewProvider(activity, runs);
  context.subscriptions.push(
    output,
    toolchain,
    builds,
    runs,
    statusBar,
    vscode.tasks.registerTaskProvider(RasterKickTaskProvider.type, new RasterKickTaskProvider(builds)),
    vscode.debug.registerDebugConfigurationProvider(
      DEBUG_TYPE,
      new RasterKickDebugConfigurationProvider(builds, toolchain),
    ),
    vscode.debug.registerDebugAdapterDescriptorFactory(DEBUG_TYPE, new RasterKickDebugAdapterFactory()),
    new LiveCheck(builds),

    command('rasterkick.build', async () => {
      const project = resolveProject();
      if (!project) return;
      const outcome = await builds.build(project);
      if (outcome && !outcome.result.ok) output.show(true);
    }),
    command('rasterkick.buildAndRun', () => runs.buildAndRun()),
    command('rasterkick.debug', async () => {
      const started = await vscode.debug.startDebugging(vscode.workspace.workspaceFolders?.[0], {
        type: DEBUG_TYPE,
        request: 'launch',
        name: 'Debug in VICE',
      });
      if (!started)
        void vscode.window.showWarningMessage(
          'RasterKick: the debug session did not start. See the RasterKick output.',
        );
    }),
    actionsView,
    activityView,
    vscode.window.createTreeView(ActionsViewProvider.id, {
      treeDataProvider: actionsView,
      showCollapseAll: false,
    }),
    vscode.window.createTreeView(ActivityViewProvider.id, { treeDataProvider: activityView }),
    command('rasterkick.clearActivity', () => activity.clear()),
    command('rasterkick.run', () => runs.runLast()),
    command('rasterkick.runInVice', () => runs.buildAndRun('vice')),
    command('rasterkick.sendToUltimate', () => runs.buildAndRun('ultimate')),
    command('rasterkick.chooseUltimate', () => ultimate.chooseHost()),
    command('rasterkick.setUltimatePassword', () => ultimate.setPassword()),
    command('rasterkick.testUltimate', () => ultimate.testConnection()),
    command('rasterkick.runInRetroDebugger', () => runs.buildAndRun('retrodebugger')),
    command('rasterkick.stopEmulator', () => {
      const n = runs.stopAll();
      void vscode.window.setStatusBarMessage(`RasterKick: stopped ${n} emulator(s)`, 3000);
    }),
    command('rasterkick.switchRunTarget', showMenu),
    command('rasterkick.toggleVideoStandard', toggleVideoStandard),
    command('rasterkick.menu', showMenu),
    command('rasterkick.openSetup', () => SetupPanel.show(context, toolchain)),
    command('rasterkick.doctor', () => runDoctor(toolchain, output)),
    command('rasterkick.chooseToolPath', (key: ToolKey) => chooseToolPath(key, toolchain)),
    command('rasterkick.importSettings', importSettings),
    command('rasterkick.createProjectFile', createProjectFile),
    command('rasterkick.addPostBuildStep', addPostBuildStep),
    command('rasterkick.showMemoryMap', () => MemoryMapPanel.show(context, builds)),
    command('rasterkick.openDocs', (file?: string) => openDocs(context.extension, file)),
    command('rasterkick.about', () => {
      void vscode.window.showInformationMessage(
        `RasterKick ${version} (preview): build and run (M1). The debugger arrives in M2.`,
      );
    }),
  );

  // ── AI (spec/04-ai-agents.md): bridge for external agents, MCP provider for VS Code agents ──
  const agentLog = new AgentLog();
  context.subscriptions.push(...collectActivity(activity, builds, runs, agentLog));
  const debugWatcher = new DebugWatcher();
  const debugTools = new DebugTools(debugWatcher, agentLog);
  context.subscriptions.push(
    agentLog,
    debugWatcher,
    debugWatcher.onCrash((e) => void offerCrashHelp(e.description)),
    vscode.window.registerWebviewViewProvider(
      C64ViewProvider.id,
      new C64ViewProvider(context, debugWatcher),
      {
        webviewOptions: { retainContextWhenHidden: false },
      },
    ),
    command('rasterkick.addRasterBreakpoint', async () => {
      const line = await vscode.window.showInputBox({
        title: 'Raster breakpoint',
        prompt: 'Stop when the raster beam reaches this line ($32, 0x32 or 50; NTSC 0–262, PAL 0–311)',
        validateInput: (v) =>
          /^(\$[0-9a-f]+|0x[0-9a-f]+|\d+)$/i.test(v.trim()) ? undefined : 'A number: $32, 0x32 or 50',
      });
      if (line) vscode.debug.addBreakpoints([new vscode.FunctionBreakpoint(`raster ${line.trim()}`)]);
    }),
    command('rasterkick.whyDidItCrash', () => explainDebugState(debugTools, agentLog, true)),
    command('rasterkick.explainDebugState', () => explainDebugState(debugTools, agentLog, false)),
    vscode.languages.registerCodeActionsProvider({ language: 'kickass' }, new FixWithAgentProvider(), {
      providedCodeActionKinds: FixWithAgentProvider.kinds,
    }),
    command('rasterkick.fixWithAgent', (uri?: vscode.Uri, diagnostic?: vscode.Diagnostic) =>
      fixWithAgent(agentLog, uri, diagnostic),
    ),
    command('rasterkick.configureAgents', () => configureAgents(context.extensionUri, agentLog)),
    command('rasterkick.showAgentLog', () => agentLog.show()),
    command('rasterkick.installSkills', () => installSkills(context.extensionUri, agentLog)),
  );
  const aiOn = (): boolean =>
    settings().get<boolean>('ai.enabled', true) && settings().get<boolean>('ai.mcp.enabled', true);
  let bridge: BridgeServer | undefined;
  if (aiOn()) {
    bridge = new BridgeServer(version, builds, toolchain, agentLog, debugTools, ultimate);
    context.subscriptions.push(bridge);
    bridge.start().catch((e: unknown) => output.appendLine(`Agent bridge not started: ${String(e)}`));
  }
  const mcpChanged = new vscode.EventEmitter<void>();
  context.subscriptions.push(
    mcpChanged,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('rasterkick.ai')) mcpChanged.fire();
    }),
    vscode.lm.registerMcpServerDefinitionProvider('rasterkick', {
      onDidChangeMcpServerDefinitions: mcpChanged.event,
      provideMcpServerDefinitions: () => {
        if (!aiOn()) return [];
        // Complete and non-interactive, so VS Code also forwards it to Copilot-harness sessions.
        // VS Code's own runtime runs the script as Node: no separate Node install needed.
        const script = vscode.Uri.joinPath(context.extensionUri, 'dist', 'mcp.mjs').fsPath;
        const env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1' };
        if (bridge?.primaryDiscoveryFile) env.RASTERKICK_BRIDGE = bridge.primaryDiscoveryFile;
        return [new vscode.McpStdioServerDefinition('RasterKick', process.execPath, [script], env, version)];
      },
    }),
  );
  // Keep the stable copy external agents use in step with this version.
  if (aiOn()) {
    try {
      stableMcpScript(context.extensionUri);
    } catch (e) {
      output.appendLine(`Could not refresh the MCP script copy: ${String(e)}`);
    }
  }
  // Language server (go to definition, references, rename, completion, hover, outline).
  void startLanguageClient(context, toolchain).catch((e: unknown) =>
    output.appendLine(`RasterKick language server failed to start: ${String(e)}`),
  );
  runDemo();
  return { version, builds, activity };
}

export function deactivate(): void {
  // Subscriptions are disposed by VS Code; emulators keep running on purpose.
}

/** Writes rasterkick.json for the active project (A3), or opens the existing one. */
async function createProjectFile(): Promise<void> {
  const project = resolveProject();
  if (!project) return;
  const path = project.configPath ?? join(project.dir, PROJECT_FILE);
  if (!existsSync(path)) {
    const content = {
      main: relative(project.dir, project.main).replace(/\\/g, '/'),
      outDir: projectOutDir(project),
      video: projectVideo(project),
    };
    await writeFile(path, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
  }
  await vscode.window.showTextDocument(vscode.Uri.file(path));
}
