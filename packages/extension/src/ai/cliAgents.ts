/**
 * Terminal agents (spec/04-ai-agents.md §2): OpenCode, Codex CLI and Gemini CLI.
 *
 * Formats checked against the official docs on 2026-12-06:
 * - OpenCode: `opencode mcp add <name> [--env K=V] -- <command…>`; file `opencode.json`
 *   → `mcp.servers.<name> { type: "local", command: [...], environment }` (V2).
 * - Codex: `codex mcp add <name> [--env K=V] -- <command…>`; `.codex/config.toml`
 *   `[mcp_servers.<name>]`, read only for trusted projects.
 * - Gemini: `gemini mcp add <name> <command> [args…] [--env K=V]`; `.gemini/settings.json`
 *   → `mcpServers.<name> { command, args, env }`; prompt hand-off `gemini -i "<prompt>"`.
 *
 * The CLI's own `mcp add` is preferred: it knows its own format and version. Every change is
 * shown to the user first.
 */
import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultDiscoverContext, which } from '@rasterkick/core';
import type { AgentLog } from './agentLog';

export type CliAgentId = 'opencode' | 'codex' | 'gemini';

export const CLI_AGENTS: Record<CliAgentId, { label: string; exe: string }> = {
  opencode: { label: 'OpenCode', exe: 'opencode' },
  codex: { label: 'Codex CLI', exe: 'codex' },
  gemini: { label: 'Gemini CLI', exe: 'gemini' },
};

export function cliPath(agent: CliAgentId): string | undefined {
  return which(CLI_AGENTS[agent].exe, defaultDiscoverContext({}, {}));
}

export interface McpLaunch {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/** The CLI arguments of `<agent> mcp add` for the RasterKick server. */
export function mcpAddArgs(agent: CliAgentId, launch: McpLaunch): string[] {
  const envFlags = Object.entries(launch.env ?? {}).flatMap(([k, v]) => ['--env', `${k}=${v}`]);
  if (agent === 'gemini') return ['mcp', 'add', 'rasterkick', launch.command, ...launch.args, ...envFlags];
  return ['mcp', 'add', 'rasterkick', ...envFlags, '--', launch.command, ...launch.args];
}

/** Merges the RasterKick entry into a JSON config object (OpenCode V2 or Gemini). */
export function withRasterKick(
  agent: 'opencode' | 'gemini',
  current: Record<string, unknown>,
  launch: McpLaunch,
): Record<string, unknown> {
  if (agent === 'opencode') {
    const mcp = (current.mcp as Record<string, unknown> | undefined) ?? {};
    const servers = (mcp.servers as Record<string, unknown> | undefined) ?? {};
    const entry = {
      type: 'local',
      command: [launch.command, ...launch.args],
      ...(launch.env ? { environment: launch.env } : {}),
    };
    return {
      $schema: 'https://opencode.ai/config.json',
      ...current,
      mcp: { ...mcp, servers: { ...servers, rasterkick: entry } },
    };
  }
  const servers = (current.mcpServers as Record<string, unknown> | undefined) ?? {};
  const entry = { command: launch.command, args: launch.args, ...(launch.env ? { env: launch.env } : {}) };
  return { ...current, mcpServers: { ...servers, rasterkick: entry } };
}

export function codexToml(launch: McpLaunch): string {
  const q = (s: string): string => JSON.stringify(s); // TOML basic strings use the same escapes
  const lines = [
    '[mcp_servers.rasterkick]',
    `command = ${q(launch.command)}`,
    `args = [${launch.args.map(q).join(', ')}]`,
  ];
  if (launch.env) {
    lines.push('', '[mcp_servers.rasterkick.env]');
    for (const [k, v] of Object.entries(launch.env)) lines.push(`${k} = ${q(v)}`);
  }
  return `${lines.join('\n')}\n`;
}

function run(file: string, args: string[], cwd: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, timeout: 30_000 }, (err, stdout, stderr) => {
      const code = err ? ((err as { code?: unknown }).code ?? 1) : 0;
      resolve({ code: typeof code === 'number' ? code : 1, out: `${stdout}${stderr}` });
    });
  });
}

const quote = (a: string): string => (/[\s"']/.test(a) ? JSON.stringify(a) : a);

/** Registers the RasterKick MCP server with a terminal agent, for this project. */
export async function configureCliAgent(
  agent: CliAgentId,
  folder: vscode.WorkspaceFolder,
  launch: McpLaunch,
  log: AgentLog,
): Promise<void> {
  const { label } = CLI_AGENTS[agent];
  const cli = cliPath(agent);
  if (cli) {
    const args = mcpAddArgs(agent, launch);
    const ok = await vscode.window.showInformationMessage(
      `Register the RasterKick MCP server with ${label} for this project?`,
      {
        modal: true,
        detail: `Runs in ${folder.name}:\n  ${[CLI_AGENTS[agent].exe, ...args].map(quote).join(' ')}`,
      },
      'Register',
    );
    if (ok !== 'Register') return;
    const r = await run(cli, args, folder.uri.fsPath);
    log.note(`${CLI_AGENTS[agent].exe} ${args.join(' ')} → exit ${r.code}`);
    if (r.code === 0) {
      void vscode.window.showInformationMessage(
        `RasterKick: ${label} can now use the rk_* tools in this project.`,
      );
    } else {
      void vscode.window.showErrorMessage(
        `RasterKick: ${label} mcp add failed: ${r.out.trim().slice(0, 300)}`,
      );
    }
    return;
  }

  if (agent === 'codex') {
    // TOML is not edited by us; Codex reads project .codex/config.toml only for trusted projects.
    const toml = codexToml(launch);
    await vscode.env.clipboard.writeText(toml);
    void vscode.window.showInformationMessage(
      'RasterKick: Codex CLI not found on PATH. The [mcp_servers.rasterkick] entry is on the clipboard: add it to ~/.codex/config.toml (or .codex/config.toml in a trusted project).',
    );
    return;
  }

  const path =
    agent === 'opencode'
      ? ([join(folder.uri.fsPath, 'opencode.jsonc'), join(folder.uri.fsPath, 'opencode.json')].find(
          existsSync,
        ) ?? join(folder.uri.fsPath, 'opencode.json'))
      : join(folder.uri.fsPath, '.gemini', 'settings.json');
  let current: Record<string, unknown> = {};
  if (existsSync(path)) {
    try {
      current = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    } catch {
      void vscode.window.showErrorMessage(
        `RasterKick: ${vscode.workspace.asRelativePath(path)} is not plain JSON (comments?); not touching it. Install the ${label} CLI and try again, or add the server by hand.`,
      );
      return;
    }
  }
  const next = withRasterKick(agent, current, launch);
  const ok = await vscode.window.showInformationMessage(
    `Add RasterKick to ${vscode.workspace.asRelativePath(path)}?`,
    {
      modal: true,
      detail: `${JSON.stringify(agent === 'opencode' ? { mcp: { servers: { rasterkick: (next.mcp as { servers: Record<string, unknown> }).servers.rasterkick } } } : { mcpServers: { rasterkick: (next.mcpServers as Record<string, unknown>).rasterkick } }, null, 2)}\n\nThe path is specific to this machine; do not commit it if others use the repository.`,
    },
    'Write',
  );
  if (ok !== 'Write') return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  log.note(`wrote ${path}`);
  void vscode.window.showInformationMessage(
    `RasterKick: added to ${vscode.workspace.asRelativePath(path)}. Restart ${label} to pick it up.`,
  );
}

/**
 * Hands a prompt to a terminal agent. Gemini takes it as `-i` (documented). OpenCode and Codex
 * get a terminal with the agent started and the prompt on the clipboard: their prompt flags
 * were not confirmed in the docs, and a wrong flag would lose the prompt.
 */
export async function handOffToCli(
  agent: CliAgentId,
  prompt: string,
  cwd: string | undefined,
): Promise<boolean> {
  const cli = cliPath(agent);
  if (!cli) return false;
  const { label } = CLI_AGENTS[agent];
  if (agent === 'gemini') {
    vscode.window.createTerminal({ name: label, shellPath: cli, shellArgs: ['-i', prompt], cwd }).show();
    return true;
  }
  await vscode.env.clipboard.writeText(prompt);
  vscode.window.createTerminal({ name: label, shellPath: cli, cwd }).show();
  void vscode.window.showInformationMessage(
    `RasterKick: ${label} is starting; the prompt is on the clipboard, paste it in.`,
  );
  return true;
}
