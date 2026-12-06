import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defaultDiscoverContext, which } from '@rasterkick/core';
import type { AgentLog } from './agentLog';

/** Where each agent family reads project skills (spec/04-ai-agents.md §7). */
const TARGETS: readonly { folder: string; label: string; agents: string }[] = [
  { folder: '.github/skills', label: '.github/skills', agents: 'GitHub Copilot' },
  {
    folder: '.agents/skills',
    label: '.agents/skills',
    agents: 'OpenCode, Codex CLI, Gemini CLI, Grok Build',
  },
  { folder: '.claude/skills', label: '.claude/skills', agents: 'Claude Code (without the plugin)' },
];

const MARKETPLACE = 'todddube/RasterKick';

function run(file: string, args: string[], cwd?: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, timeout: 120_000 }, (err, stdout, stderr) => {
      const code = err ? ((err as { code?: unknown }).code ?? 1) : 0;
      resolve({ code: typeof code === 'number' ? code : 1, out: `${stdout}${stderr}` });
    });
  });
}

/** "RasterKick: Install Agent Skills / Plugin…" */
export async function installSkills(extensionUri: vscode.Uri, log: AgentLog): Promise<void> {
  const bundled = vscode.Uri.joinPath(extensionUri, 'dist', 'skills').fsPath;
  const skills = existsSync(bundled)
    ? readdirSync(bundled, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    : [];
  const claude = which('claude', defaultDiscoverContext({}, {}));
  interface Item extends vscode.QuickPickItem {
    kind2: 'plugin' | 'folder';
    folder?: string;
  }
  const items: Item[] = [
    {
      label: '$(extensions) Claude Code plugin',
      description: claude ? 'claude CLI found' : 'needs the claude CLI',
      detail: `Skills + the rk_* tools, for every project: claude plugin install rasterkick (marketplace ${MARKETPLACE})`,
      kind2: 'plugin',
      picked: !!claude,
    },
    ...TARGETS.map((t) => ({
      label: `$(folder) ${t.label}`,
      description: t.agents,
      detail: `Copy the ${skills.length} skills into this project`,
      kind2: 'folder' as const,
      folder: t.folder,
    })),
  ];
  const picks = await vscode.window.showQuickPick(items, {
    title: 'RasterKick: install the C64 skills for your agent',
    canPickMany: true,
  });
  if (!picks?.length) return;

  if (picks.some((p) => p.kind2 === 'plugin')) await installPlugin(claude, log);

  const folders = picks.filter((p) => p.kind2 === 'folder');
  if (!folders.length) return;
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) {
    void vscode.window.showWarningMessage('RasterKick: open a folder first.');
    return;
  }
  if (!skills.length) {
    void vscode.window.showErrorMessage('RasterKick: this build of the extension has no skills bundled.');
    return;
  }
  const targets = folders.map((f) => join(root, f.folder!));
  const ok = await vscode.window.showInformationMessage(
    `Copy ${skills.length} C64 skills into ${folders.map((f) => f.folder).join(', ')}?`,
    {
      modal: true,
      detail: `${skills.join(', ')}\n\nOnly these skill folders are replaced; nothing else in those folders is touched.`,
    },
    'Copy',
  );
  if (ok !== 'Copy') return;
  for (const target of targets) {
    for (const name of skills)
      cpSync(join(bundled, name), join(target, name), { recursive: true, force: true });
    log.note(`copied ${skills.length} skills to ${target}`);
  }
  void vscode.window.showInformationMessage(
    `RasterKick: skills copied to ${folders.map((f) => f.folder).join(', ')}.`,
  );
}

async function installPlugin(claude: string | undefined, log: AgentLog): Promise<void> {
  if (!claude) {
    await vscode.env.clipboard.writeText(`/plugin install rasterkick --marketplace ${MARKETPLACE}`);
    void vscode.window.showInformationMessage(
      'RasterKick: the claude CLI was not found. The install command is on the clipboard: paste it into Claude Code.',
    );
    return;
  }
  const steps = [
    ['plugin', 'marketplace', 'add', MARKETPLACE],
    ['plugin', 'install', 'rasterkick@rasterkick'],
  ];
  const ok = await vscode.window.showInformationMessage(
    'Install the RasterKick plugin in Claude Code?',
    {
      modal: true,
      detail: `Runs:\n${steps.map((s) => `  claude ${s.join(' ')}`).join('\n')}\n\nFor all your projects; restart Claude Code afterwards.`,
    },
    'Install',
  );
  if (ok !== 'Install') return;
  for (const args of steps) {
    const r = await run(claude, args);
    log.note(`claude ${args.join(' ')} → exit ${r.code}`);
    if (r.code !== 0 && !/already/i.test(r.out)) {
      void vscode.window.showErrorMessage(
        `RasterKick: claude ${args.join(' ')} failed: ${r.out.trim().slice(0, 300)}`,
      );
      return;
    }
  }
  void vscode.window.showInformationMessage(
    'RasterKick: plugin installed in Claude Code. Restart Claude Code to use it.',
  );
}
