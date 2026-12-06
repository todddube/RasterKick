import * as vscode from 'vscode';
import type { BuildService } from '../build';
import { settings, strings } from '../config';
import { activeSourceFile, projectVideo, resolveProject } from '../project';
import { MissingToolError, reportMissingTool, type Toolchain } from '../toolchain';
import { ViceDebugSession, type RasterKickLaunchArgs } from './viceDebugSession';

export const DEBUG_TYPE = 'rasterkick';

/** What a user writes in launch.json (everything else is filled in here). */
interface UserLaunchConfig extends vscode.DebugConfiguration {
  /** Any .asm file of the project; default: the active editor. */
  main?: string;
  /** Build before debugging (default true). */
  build?: boolean;
  /** Use this .prg instead of building (with `debugInfo` for source-level debugging). */
  program?: string;
  debugInfo?: string;
  stopOnEntry?: boolean;
  entry?: string;
  video?: 'ntsc' | 'pal';
  viceArgs?: string[];
  backend?: 'vice' | 'retrodebugger';
}

/**
 * F5: build the project, then launch VICE under the debugger (D2/D3). Works without a
 * launch.json; the default configuration debugs the project of the active .asm file.
 */
export class RasterKickDebugConfigurationProvider implements vscode.DebugConfigurationProvider {
  constructor(
    private readonly builds: BuildService,
    private readonly toolchain: Toolchain,
  ) {}

  provideDebugConfigurations(): vscode.DebugConfiguration[] {
    return [
      {
        type: DEBUG_TYPE,
        request: 'launch',
        name: 'Debug in VICE',
        stopOnEntry: false,
      },
      {
        type: DEBUG_TYPE,
        request: 'launch',
        name: 'Debug in RetroDebugger',
        backend: 'retrodebugger',
        stopOnEntry: false,
      },
    ];
  }

  async resolveDebugConfiguration(
    _folder: vscode.WorkspaceFolder | undefined,
    config: UserLaunchConfig,
  ): Promise<vscode.DebugConfiguration | undefined> {
    // F5 with no launch.json: VS Code passes an empty configuration.
    if (!config.type && !config.request && !config.name) {
      config.type = DEBUG_TYPE;
      config.request = 'launch';
      config.name = 'Debug in VICE';
    }
    if (config.request === 'attach') {
      void vscode.window.showErrorMessage('RasterKick: attaching to a running VICE is not supported yet.');
      return undefined;
    }
    const main = config.main ? vscode.Uri.file(config.main) : activeSourceFile();
    const project = resolveProject(main);
    // launch.json, then rasterkick.json, then the setting.
    const backend =
      config.backend ??
      project?.config?.debug?.backend ??
      (settings().get<string>('debug.backend') === 'retrodebugger' ? 'retrodebugger' : 'vice');

    let x64sc = '';
    let retrodebugger: string | undefined;
    try {
      if (backend === 'retrodebugger') retrodebugger = this.toolchain.require('retrodebugger');
      else x64sc = this.toolchain.require('x64sc');
    } catch (e) {
      if (e instanceof MissingToolError) void reportMissingTool(e);
      else throw e;
      return undefined;
    }
    let program = config.program;
    let debugInfo = config.debugInfo;

    if (!program) {
      if (!project) return undefined; // resolveProject already explained why
      if (config.build !== false) {
        const outcome = await this.builds.build(project);
        if (!outcome) return undefined;
        if (!outcome.result.ok) {
          const pick = await vscode.window.showErrorMessage(
            'RasterKick: the build failed, so there is nothing to debug.',
            'Show Problems',
          );
          if (pick) void vscode.commands.executeCommand('workbench.actions.view.problems');
          return undefined;
        }
        program = outcome.result.prg;
        debugInfo = outcome.result.dbg;
      } else {
        const last = this.builds.last(project);
        program = last?.result.prg;
        debugInfo = last?.result.dbg;
      }
      if (!program) {
        void vscode.window.showErrorMessage('RasterKick: no .prg to debug. Build the project first.');
        return undefined;
      }
      if (!debugInfo) {
        void vscode.window.showWarningMessage(
          'RasterKick: no .dbg file, so breakpoints in source will not work. Set rasterkick.build.debugArtifacts to "always".',
        );
      }
    }

    const resolved: RasterKickLaunchArgs & vscode.DebugConfiguration = {
      ...config,
      type: DEBUG_TYPE,
      request: 'launch',
      name: config.name,
      program,
      debugInfo,
      backend,
      x64sc,
      ...(retrodebugger ? { retrodebugger } : {}),
      retrodebuggerHeadless: settings().get<boolean>('retrodebugger.headless', false),
      video: config.video ?? projectVideo(project),
      cwd: project?.dir,
      warpOnLoad: settings().get<boolean>('vice.warpOnLoad', true),
      viceArgs: [...strings('vice.args'), ...(config.viceArgs ?? [])],
      trace: settings().get<boolean>('debug.trace', false),
    };
    return resolved;
  }
}

export class RasterKickDebugAdapterFactory implements vscode.DebugAdapterDescriptorFactory {
  createDebugAdapterDescriptor(): vscode.DebugAdapterDescriptor {
    return new vscode.DebugAdapterInlineImplementation(new ViceDebugSession());
  }
}
