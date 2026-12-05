import * as vscode from 'vscode';
import { ProjectFileError, detectProject, type Project, type VideoStandard } from '@rasterkick/core';
import { runTargetSetting, settings, strings, videoSetting, type RunTarget } from './config';

/** The source file RasterKick should act on: the active Kick Assembler editor, else any visible one. */
export function activeSourceFile(): vscode.Uri | undefined {
  const editors = [vscode.window.activeTextEditor, ...vscode.window.visibleTextEditors];
  return editors.find((e) => e?.document.languageId === 'kickass' && e.document.uri.scheme === 'file')
    ?.document.uri;
}

/** Detects the project of `file` (or the active editor). Shows an error and returns undefined on failure. */
export function resolveProject(file = activeSourceFile()): Project | undefined {
  if (!file) {
    void vscode.window.showWarningMessage('RasterKick: open a Kick Assembler (.asm) file first.');
    return undefined;
  }
  const folder = vscode.workspace.getWorkspaceFolder(file);
  try {
    return detectProject(file.fsPath, { workspaceRoot: folder?.uri.fsPath });
  } catch (e) {
    if (e instanceof ProjectFileError) {
      void vscode.window.showErrorMessage(`RasterKick: ${e.message}`, 'Open File').then((pick) => {
        if (pick) void vscode.window.showTextDocument(vscode.Uri.file(e.path));
      });
      return undefined;
    }
    throw e;
  }
}

/** Like resolveProject, but silent: for status bar and menus, where a popup would be noise. */
export function resolveProjectQuiet(file: vscode.Uri | undefined): Project | undefined {
  if (!file) return undefined;
  try {
    return detectProject(file.fsPath, {
      workspaceRoot: vscode.workspace.getWorkspaceFolder(file)?.uri.fsPath,
    });
  } catch {
    return undefined;
  }
}

/** Effective per-project values: rasterkick.json wins over settings. */
export function projectVideo(project: Project | undefined): VideoStandard {
  return project?.config?.video ?? videoSetting();
}

export function projectRunTarget(project: Project | undefined): RunTarget {
  return project?.config?.run?.target ?? runTargetSetting();
}

export function projectOutDir(project: Project): string {
  return project.config?.outDir ?? settings().get<string>('build.outDir') ?? 'bin';
}

export function projectLibdirs(project: Project): string[] {
  return [...strings('kickass.libdirs'), ...(project.config?.libdirs ?? [])];
}

export function projectDefines(project: Project): string[] {
  return [...strings('kickass.defines'), ...(project.config?.defines ?? [])];
}

export function projectKickassArgs(project: Project): string[] {
  return [...strings('kickass.args'), ...(project.config?.kickassArgs ?? [])];
}
