import * as vscode from 'vscode';
import { DEFAULT_VIDEO_STANDARD, FRAME_TIMING } from '@rasterkick/core';

/**
 * RasterKick extension entry point.
 *
 * M0 scaffold: activates on the `kickass` language, sets up the output channel and the
 * status bar item that later milestones fill in (backend · video standard · agent).
 * See spec/03-roadmap.md for what lands when.
 */

/** Exposed to tests and to other extensions via `vscode.extensions.getExtension(...).exports`. */
export interface RasterKickApi {
  readonly version: string;
}

export function activate(context: vscode.ExtensionContext): RasterKickApi {
  const version = String(context.extension.packageJSON.version ?? '0.0.0');
  const output = vscode.window.createOutputChannel('RasterKick');
  output.appendLine(`RasterKick ${version} activated.`);

  const timing = FRAME_TIMING[DEFAULT_VIDEO_STANDARD];
  const status = vscode.window.createStatusBarItem('rasterkick.status', vscode.StatusBarAlignment.Left, 50);
  status.name = 'RasterKick';
  status.text = `$(chip) ${timing.standard.toUpperCase()}`;
  status.tooltip = `RasterKick ${version}: ${timing.chip}, ${timing.cyclesPerFrame} cycles/frame`;
  status.command = 'rasterkick.about';

  const updateVisibility = (editor: vscode.TextEditor | undefined): void => {
    if (editor?.document.languageId === 'kickass') status.show();
    else status.hide();
  };
  updateVisibility(vscode.window.activeTextEditor);

  context.subscriptions.push(
    output,
    status,
    vscode.window.onDidChangeActiveTextEditor(updateVisibility),
    vscode.commands.registerCommand('rasterkick.about', () => {
      void vscode.window.showInformationMessage(
        `RasterKick ${version} (preview). Build, run and debug arrive in M1/M2.`,
      );
    }),
  );

  return { version };
}

export function deactivate(): void {
  // Nothing to tear down yet: subscriptions are disposed by VS Code.
}
