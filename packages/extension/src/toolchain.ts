import * as vscode from 'vscode';
import {
  defaultDiscoverContext,
  findCandidates,
  readSharedConfigSync,
  type ToolCandidate,
  type ToolKey,
} from '@rasterkick/core';
import { TOOL_LABEL, TOOL_SETTING, toolSettings } from './config';

/** Raised when a required tool cannot be found; the UI turns it into a "Doctor / Set path" prompt. */
export class MissingToolError extends Error {
  override readonly name = 'MissingToolError';
  constructor(readonly tool: ToolKey) {
    super(`${TOOL_LABEL[tool]} not found.`);
  }
}

/**
 * Resolves tool paths through @rasterkick/core discovery. Results are cached until settings
 * change; discovery itself is cheap (a few stat calls) but runs on every build otherwise.
 */
export class Toolchain implements vscode.Disposable {
  private cache = new Map<ToolKey, ToolCandidate[]>();
  private readonly listener: vscode.Disposable;

  constructor() {
    this.listener = vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('rasterkick')) this.invalidate();
    });
  }

  invalidate(): void {
    this.cache.clear();
  }

  candidates(key: ToolKey): ToolCandidate[] {
    let hit = this.cache.get(key);
    if (!hit) {
      hit = findCandidates(key, defaultDiscoverContext(toolSettings(), readSharedConfigSync()));
      this.cache.set(key, hit);
    }
    return hit;
  }

  find(key: ToolKey): ToolCandidate | undefined {
    return this.candidates(key)[0];
  }

  /** The tool's path, or throws MissingToolError. */
  require(key: ToolKey): string {
    const hit = this.find(key);
    if (!hit) throw new MissingToolError(key);
    return hit.path;
  }

  dispose(): void {
    this.listener.dispose();
  }
}

/** Shows "X not found" with actions to pick the file or open Doctor. */
export async function reportMissingTool(err: MissingToolError): Promise<void> {
  const setting = TOOL_SETTING[err.tool];
  const pick = await vscode.window.showErrorMessage(
    `RasterKick: ${err.message} Set its path or run Doctor to see what was searched.`,
    'Choose File…',
    'Run Doctor',
  );
  if (pick === 'Choose File…' && setting) {
    await vscode.commands.executeCommand('rasterkick.chooseToolPath', err.tool);
  } else if (pick === 'Run Doctor') {
    await vscode.commands.executeCommand('rasterkick.doctor');
  }
}
