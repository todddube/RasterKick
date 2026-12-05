import * as vscode from 'vscode';
import {
  osKey,
  pathStyle,
  resolvePerOs,
  type PerOs,
  type ToolKey,
  type VideoStandard,
} from '@rasterkick/core';

/** Typed access to `rasterkick.*` settings. Read fresh each time: settings can change at any moment. */
export function settings(scope?: vscode.ConfigurationScope): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('rasterkick', scope);
}

/** A path setting resolved for this OS (string or `{osx, windows, linux}`); undefined when empty. */
export function pathSetting(key: string, scope?: vscode.ConfigurationScope): string | undefined {
  return resolvePerOs(settings(scope).get<PerOs<string>>(key));
}

/** Tool path settings keyed the same way as c64-agent-kit's config. */
export const TOOL_SETTING: Record<ToolKey, string | undefined> = {
  java: 'java.path',
  kickass_jar: 'kickass.jar',
  x64sc: 'vice.path',
  retrodebugger: 'retrodebugger.path',
  c1541: 'tools.c1541',
  petcat: 'tools.petcat',
  exomizer: 'tools.exomizer',
  regenerator: undefined,
};

export const TOOL_LABEL: Record<ToolKey, string> = {
  java: 'Java',
  kickass_jar: 'Kick Assembler',
  x64sc: 'VICE (x64sc)',
  retrodebugger: 'RetroDebugger',
  c1541: 'c1541',
  petcat: 'petcat',
  exomizer: 'exomizer',
  regenerator: 'Regenerator 2000',
};

export function toolSettings(scope?: vscode.ConfigurationScope): Partial<Record<ToolKey, string>> {
  const out: Partial<Record<ToolKey, string>> = {};
  for (const [key, setting] of Object.entries(TOOL_SETTING) as [ToolKey, string | undefined][]) {
    const value = setting ? pathSetting(setting, scope) : undefined;
    if (value) out[key] = value;
  }
  return out;
}

export type RunTarget = 'vice' | 'retrodebugger' | 'custom';

export function strings(key: string, scope?: vscode.ConfigurationScope): string[] {
  return settings(scope).get<string[]>(key) ?? [];
}

export function videoSetting(scope?: vscode.ConfigurationScope): VideoStandard {
  return settings(scope).get<VideoStandard>('video.standard') ?? 'ntsc';
}

export function runTargetSetting(scope?: vscode.ConfigurationScope): RunTarget {
  return settings(scope).get<RunTarget>('run.target') ?? 'vice';
}

/** Writes a setting to the most specific place that already defines it (folder > workspace > user). */
export async function updateSetting(
  key: string,
  value: unknown,
  scope?: vscode.ConfigurationScope,
): Promise<void> {
  const cfg = settings(scope);
  const info = cfg.inspect(key);
  const target =
    info?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget.WorkspaceFolder
      : info?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
  await cfg.update(key, value, target);
}

/**
 * Sets a path setting for this OS only, keeping other OSes' values: a plain string becomes
 * `{ <other OS>: old, <this OS>: new }` when the old value looks like another OS's path.
 */
export async function updatePathSetting(key: string, path: string): Promise<void> {
  const here = osKey();
  const current = settings().get<PerOs<string>>(key);
  let next: PerOs<string> = path;
  if (current && typeof current === 'object') {
    next = { ...current, [here]: path };
  } else if (typeof current === 'string' && current.trim() !== '') {
    const style = pathStyle(current);
    if (style && style !== here) next = { [style]: current, [here]: path };
  }
  await updateSetting(key, next);
}
