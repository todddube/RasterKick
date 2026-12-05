import * as vscode from 'vscode';
import { delimiter } from 'node:path';
import { osKey, pathStyle, resolvePerOs, type OsKey, type PerOs } from '@rasterkick/core';
import { settings, updateSetting } from './config';

/**
 * Import from other C64 extensions (H3). The owner's settings.json still holds paths for
 * kickass-c64, paulhocker's kickassembler, kickass-studio, vs64 and x16-kickAss, some of them
 * Windows paths synced from another machine. Each value goes into the matching per-OS slot.
 */
interface Mapping {
  readonly from: string;
  readonly to: string;
  /** Converts the old value (e.g. an install dir) to RasterKick's (the jar inside it). */
  readonly convert?: (value: string) => string;
  readonly kind?: 'path' | 'list';
}

const MAPPINGS: readonly Mapping[] = [
  { from: 'kickass-c64.kickAssJar', to: 'kickass.jar' },
  { from: 'kickassembler.assembler.jar', to: 'kickass.jar' },
  { from: 'kickass-studio.kickAssJar', to: 'kickass.jar' },
  { from: 'x16-kickAss.kickAssJar', to: 'kickass.jar' },
  {
    from: 'vs64.kickInstallDir',
    to: 'kickass.jar',
    convert: (dir) =>
      /\.jar$/i.test(dir)
        ? dir
        : `${dir.replace(/[\\/]+$/, '')}${pathStyle(dir) === 'windows' ? '\\' : '/'}KickAss.jar`,
  },
  { from: 'kickass-c64.javaBin', to: 'java.path' },
  { from: 'kickassembler.java.runtime', to: 'java.path' },
  { from: 'kickass-studio.javaBin', to: 'java.path' },
  { from: 'kickass-c64.viceBin', to: 'vice.path' },
  { from: 'kickassembler.emulator.runtime', to: 'vice.path' },
  { from: 'kickass-studio.viceBin', to: 'vice.path' },
  { from: 'kickass-c64.c64DebuggerBin', to: 'retrodebugger.path' },
  { from: 'kickassembler.debugger.runtime', to: 'retrodebugger.path' },
  { from: 'kickass-c64.kickAssAdditionalClassPath', to: 'kickass.classpath', kind: 'list' },
];

/** Keys we never import as paths: bare commands like `java` / `x64` carry no information. */
function isUsefulPath(v: string): boolean {
  return v.trim() !== '' && /[\\/]/.test(v);
}

interface Candidate extends vscode.QuickPickItem {
  readonly to: string;
  readonly os: OsKey;
  readonly value: string | string[];
}

function readRaw(key: string): string | undefined {
  const info = vscode.workspace.getConfiguration().inspect<unknown>(key);
  const v = info?.workspaceValue ?? info?.globalValue;
  return typeof v === 'string' ? v : undefined;
}

export function findImportCandidates(): Candidate[] {
  const here = osKey();
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const m of MAPPINGS) {
    const raw = readRaw(m.from);
    if (!raw) continue;
    if (m.kind === 'list') {
      const jars = raw.split(delimiter).filter(isUsefulPath);
      if (!jars.length) continue;
      out.push({
        label: `rasterkick.${m.to}`,
        description: jars.join(', '),
        detail: `from ${m.from}`,
        picked: true,
        to: m.to,
        os: here,
        value: jars,
      });
      continue;
    }
    if (!isUsefulPath(raw)) continue;
    const value = m.convert ? m.convert(raw) : raw;
    const os = pathStyle(value) ?? here;
    const dedupe = `${m.to}|${os}`;
    if (seen.has(dedupe)) continue; // first mapping per setting and OS wins (list is in preference order)
    seen.add(dedupe);
    const existing = resolvePerOs(
      settings().get<PerOs<string>>(m.to),
      os === 'osx' ? 'darwin' : os === 'windows' ? 'win32' : 'linux',
    );
    out.push({
      label: `rasterkick.${m.to}  [${os === 'osx' ? 'macOS' : os === 'windows' ? 'Windows' : 'Linux'}]`,
      description: value,
      detail: `from ${m.from}${existing ? ` · replaces ${existing}` : ''}`,
      picked: !existing,
      to: m.to,
      os,
      value,
    });
  }
  return out;
}

export async function importSettings(): Promise<void> {
  const candidates = findImportCandidates();
  if (!candidates.length) {
    void vscode.window.showInformationMessage('RasterKick: no settings from other C64 extensions found.');
    return;
  }
  const picked = await vscode.window.showQuickPick(candidates, {
    title: 'Import settings from other C64 extensions',
    placeHolder: 'Ticked values will be written to RasterKick settings (each path goes to its OS slot)',
    canPickMany: true,
    matchOnDescription: true,
  });
  if (!picked?.length) return;

  // Group by target setting so several OS slots merge into one object.
  const byTarget = new Map<string, Candidate[]>();
  for (const c of picked) byTarget.set(c.to, [...(byTarget.get(c.to) ?? []), c]);
  for (const [to, list] of byTarget) {
    const first = list[0];
    if (first && Array.isArray(first.value)) {
      const current = settings().get<string[]>(to) ?? [];
      await updateSetting(to, [...new Set([...current, ...first.value])]);
      continue;
    }
    const current = settings().get<PerOs<string>>(to);
    const next: Partial<Record<OsKey, string>> =
      current && typeof current === 'object'
        ? { ...current }
        : typeof current === 'string' && current
          ? { [pathStyle(current) ?? osKey()]: current }
          : {};
    for (const c of list) next[c.os] = c.value as string;
    const keys = Object.keys(next);
    await updateSetting(to, keys.length === 1 && keys[0] === osKey() ? next[osKey()] : next);
  }

  const next = await vscode.window.showInformationMessage(
    `RasterKick: imported ${picked.length} setting(s). Other Kick Assembler extensions also claim .asm files; disable them for this workspace to avoid conflicts?`,
    'Show Them',
  );
  if (next) await vscode.commands.executeCommand('workbench.extensions.search', '@installed kick assembler');
}
