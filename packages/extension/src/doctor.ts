import * as vscode from 'vscode';
import { access } from 'node:fs/promises';
import {
  ALL_TOOLS,
  defaultDiscoverContext,
  enclosingAppBundle,
  isQuarantined,
  normalizeToolPath,
  probeTool,
  readSharedConfigSync,
  sharedConfigPath,
  writeSharedConfig,
  type ProbeResult,
  type ToolCandidate,
  type ToolKey,
} from '@rasterkick/core';
import { TOOL_LABEL, TOOL_SETTING, toolSettings, updatePathSetting } from './config';
import type { Toolchain } from './toolchain';

const REQUIRED: ReadonlySet<ToolKey> = new Set(['java', 'kickass_jar']);
const WHAT_FOR: Record<ToolKey, string> = {
  java: 'runs Kick Assembler',
  kickass_jar: 'assembles your code',
  x64sc: 'Run / Debug in VICE',
  retrodebugger: 'Run in RetroDebugger',
  c1541: 'disk images (M3)',
  petcat: 'BASIC tools',
  exomizer: 'packing (post-build, M3)',
  regenerator: 'disassembly (companion)',
};

const SOURCE_LABEL: Record<ToolCandidate['source'], string> = {
  setting: 'from your settings',
  env: 'from an environment variable',
  'shared-config': 'from c64-agent-kit config',
  path: 'found on PATH',
  search: 'auto-detected',
};

interface ToolReport {
  readonly key: ToolKey;
  readonly chosen: ToolCandidate | undefined;
  readonly alternatives: readonly ToolCandidate[];
  readonly probe: ProbeResult | undefined;
  readonly quarantined: boolean;
}

/** Doctor (A1): discover + probe every tool, print a report, offer a fix for each problem. */
export async function runDoctor(toolchain: Toolchain, output: vscode.OutputChannel): Promise<void> {
  toolchain.invalidate();
  const reports = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'RasterKick Doctor: checking tools…' },
    async () => {
      const java = toolchain.find('java')?.path;
      return Promise.all(
        ALL_TOOLS.map(async (key): Promise<ToolReport> => {
          const all = toolchain.candidates(key);
          const chosen = all[0];
          const [probe, quarantined] = chosen
            ? await Promise.all([probeTool(key, chosen.path, java), isQuarantined(chosen.path)])
            : [undefined, false];
          return { key, chosen, alternatives: all.slice(1), probe, quarantined };
        }),
      );
    },
  );

  printReport(reports, output);
  await showReport(reports, toolchain);
}

function status(r: ToolReport): { icon: string; problem?: string } {
  if (!r.chosen) return { icon: REQUIRED.has(r.key) ? '$(error)' : '$(circle-slash)', problem: 'not found' };
  if (r.probe && !r.probe.ok) return { icon: '$(warning)', problem: r.probe.problem };
  if (r.quarantined) return { icon: '$(warning)', problem: 'blocked by macOS Gatekeeper (quarantined)' };
  return { icon: '$(pass-filled)' };
}

function printReport(reports: readonly ToolReport[], output: vscode.OutputChannel): void {
  output.appendLine('\n── RasterKick Doctor ──');
  for (const r of reports) {
    const s = status(r);
    const version = r.probe?.version ? ` ${r.probe.version}` : '';
    output.appendLine(
      `${s.problem ? (REQUIRED.has(r.key) && !r.chosen ? '✘' : '⚠') : '✔'} ${TOOL_LABEL[r.key]}${version}: ${r.chosen?.path ?? 'not found'}${r.chosen ? ` (${SOURCE_LABEL[r.chosen.source]})` : ''}${s.problem ? `  ← ${s.problem}` : ''}`,
    );
    for (const [k, v] of Object.entries(r.probe?.details ?? {})) output.appendLine(`    ${k}: ${v}`);
    for (const alt of r.alternatives)
      output.appendLine(`    also found: ${alt.path} (${SOURCE_LABEL[alt.source]})`);
  }
  output.appendLine(`Shared tool config (c64-agent-kit): ${sharedConfigPath()}`);
}

interface DoctorItem extends vscode.QuickPickItem {
  report?: ToolReport;
  action?: 'save-shared';
}

async function showReport(reports: readonly ToolReport[], toolchain: Toolchain): Promise<void> {
  const items: DoctorItem[] = reports.map((r) => {
    const s = status(r);
    const version = r.probe?.version ? ` ${r.probe.version}` : '';
    const flavour = r.probe?.details?.flavour === 'mcp-fork' ? ' · MCP build' : '';
    return {
      label: `${s.icon} ${TOOL_LABEL[r.key]}${version}${flavour}`,
      description: r.chosen
        ? `${SOURCE_LABEL[r.chosen.source]}${r.alternatives.length ? ` · ${r.alternatives.length + 1} found` : ''}`
        : WHAT_FOR[r.key],
      detail: s.problem ? `${s.problem}${r.chosen ? `: ${r.chosen.path}` : ''}` : r.chosen?.path,
      report: r,
    };
  });
  items.push(
    { label: '', kind: vscode.QuickPickItemKind.Separator },
    {
      label: '$(save) Save these paths to the shared c64-agent-kit config',
      detail: `${sharedConfigPath()} (also used by c64.py, so agents use the same tools)`,
      action: 'save-shared',
    },
  );

  const missingRequired = reports.filter((r) => REQUIRED.has(r.key) && !r.chosen).length;
  const pick = await vscode.window.showQuickPick(items, {
    title: missingRequired
      ? `RasterKick Doctor: ${missingRequired} required tool(s) missing`
      : 'RasterKick Doctor: pick a tool to change it',
    matchOnDetail: true,
  });
  if (!pick) return;
  if (pick.action === 'save-shared') {
    await saveShared(reports);
    return;
  }
  if (pick.report) await fixTool(pick.report, toolchain);
}

async function fixTool(r: ToolReport, toolchain: Toolchain): Promise<void> {
  interface Action extends vscode.QuickPickItem {
    run: () => PromiseLike<unknown>;
  }
  const actions: Action[] = [
    { label: '$(folder-opened) Choose file…', run: () => chooseToolPath(r.key, toolchain) },
    ...r.alternatives.map((alt) => ({
      label: `$(arrow-right) Use ${alt.path}`,
      description: SOURCE_LABEL[alt.source],
      run: () => setToolPath(r.key, alt.path, toolchain),
    })),
  ];
  if (r.quarantined && r.chosen) {
    const target = enclosingAppBundle(r.chosen.path) ?? r.chosen.path;
    const cmd = `xattr -dr com.apple.quarantine ${JSON.stringify(target)}`;
    actions.push({
      label: '$(copy) Copy the command that clears the quarantine flag',
      detail: `${cmd}   (or right-click the app in Finder → Open once)`,
      run: () => vscode.env.clipboard.writeText(cmd),
    });
  }
  if (r.chosen) {
    actions.push({
      label: '$(copy) Copy path',
      run: () => vscode.env.clipboard.writeText(r.chosen?.path ?? ''),
    });
  }
  const setting = TOOL_SETTING[r.key];
  if (setting) {
    actions.push({
      label: '$(gear) Open setting',
      run: () => vscode.commands.executeCommand('workbench.action.openSettings', `rasterkick.${setting}`),
    });
  }
  const pick = await vscode.window.showQuickPick(actions, { title: TOOL_LABEL[r.key] });
  await pick?.run();
}

/** File picker for a tool. Understands macOS app bundles (VICE.app → bin/x64sc, Retro Debugger.app → executable). */
export async function chooseToolPath(key: ToolKey, toolchain: Toolchain): Promise<void> {
  const isMac = process.platform === 'darwin';
  const picked = await vscode.window.showOpenDialog({
    title: `Choose ${TOOL_LABEL[key]}`,
    canSelectFiles: true,
    canSelectFolders: isMac, // .app bundles are folders
    canSelectMany: false,
    filters: key === 'kickass_jar' ? { 'Kick Assembler': ['jar'] } : undefined,
  });
  const path = picked?.[0]?.fsPath;
  if (path) await setToolPath(key, path, toolchain);
}

async function setToolPath(key: ToolKey, picked: string, toolchain: Toolchain): Promise<void> {
  const setting = TOOL_SETTING[key];
  if (!setting) return;
  const ctx = defaultDiscoverContext(toolSettings(), readSharedConfigSync());
  const path = normalizeToolPath(key, picked, ctx);
  try {
    await access(path);
  } catch {
    void vscode.window.showErrorMessage(`RasterKick: ${path} does not exist.`);
    return;
  }
  const probe = await probeTool(key, path, toolchain.find('java')?.path);
  if (!probe.ok) {
    const go = await vscode.window.showWarningMessage(
      `RasterKick: ${TOOL_LABEL[key]} at ${path} did not check out: ${probe.problem ?? 'unknown problem'}. Use it anyway?`,
      'Use Anyway',
    );
    if (!go) return;
  }
  await updatePathSetting(setting, path);
  toolchain.invalidate();
  void vscode.window.showInformationMessage(
    `RasterKick: ${TOOL_LABEL[key]}${probe.version ? ` ${probe.version}` : ''} set to ${path}`,
  );
}

async function saveShared(reports: readonly ToolReport[]): Promise<void> {
  const updates: Partial<Record<ToolKey, string>> = {};
  for (const r of reports) if (r.chosen) updates[r.key] = r.chosen.path;
  const list = Object.entries(updates)
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');
  const ok = await vscode.window.showWarningMessage(
    `Write these tool paths to ${sharedConfigPath()}? c64-agent-kit's c64.py reads this file too.`,
    { modal: true, detail: list },
    'Write',
  );
  if (ok !== 'Write') return;
  await writeSharedConfig(updates);
  void vscode.window.showInformationMessage(
    `RasterKick: saved ${Object.keys(updates).length} tool paths to ${sharedConfigPath()}`,
  );
}
