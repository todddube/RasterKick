import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultDiscoverContext, rasterkickConfigDir, which } from '@rasterkick/core';
import { settings } from '../config';
import type { AgentLog } from './agentLog';
import { CLI_AGENTS, cliPath, configureCliAgent, handOffToCli, type CliAgentId } from './cliAgents';

/**
 * Agent adapters (spec/04-ai-agents.md §2): Claude Code, GitHub Copilot, and the terminal
 * agents OpenCode, Codex CLI and Gemini CLI (cliAgents.ts), plus a clipboard fallback. Each adapter can detect itself, receive a prompt
 * (hand-off), and register the RasterKick MCP server, always with the user's consent.
 */
export type AgentId = 'claude-code' | 'copilot' | CliAgentId | 'clipboard';

export const AGENT_LABEL: Record<AgentId, string> = {
  'claude-code': 'Claude Code',
  copilot: 'Copilot',
  opencode: CLI_AGENTS.opencode.label,
  codex: CLI_AGENTS.codex.label,
  gemini: CLI_AGENTS.gemini.label,
  clipboard: 'clipboard',
};

const CLAUDE_EXTENSION = 'anthropic.claude-code';
const COPILOT_CHAT_EXTENSION = 'github.copilot-chat';

function onPath(name: string): string | undefined {
  return which(name, defaultDiscoverContext({}, {}));
}

export function detectAgents(): AgentId[] {
  const found: AgentId[] = [];
  if (vscode.extensions.getExtension(CLAUDE_EXTENSION) || onPath('claude')) found.push('claude-code');
  if (vscode.extensions.getExtension(COPILOT_CHAT_EXTENSION)) found.push('copilot');
  for (const id of Object.keys(CLI_AGENTS) as CliAgentId[]) if (cliPath(id)) found.push(id);
  found.push('clipboard');
  return found;
}

/** The agent ✨ actions go to: the setting, or the first one detected. */
export function chosenAgent(): AgentId {
  const configured = settings().get<string>('ai.agent', 'auto');
  if (configured !== 'auto' && configured in AGENT_LABEL) return configured as AgentId;
  return detectAgents()[0] ?? 'clipboard';
}

/** Sends a prompt to an agent. Never sends it anywhere the user did not choose. */
export async function handOff(
  agent: AgentId,
  prompt: string,
  cwd: string | undefined,
  log: AgentLog,
): Promise<void> {
  log.note(`hand-off to ${AGENT_LABEL[agent]} (${prompt.length} chars)`);
  if (agent === 'claude-code') {
    if (vscode.extensions.getExtension(CLAUDE_EXTENSION)) {
      try {
        // Claude Code VS Code extension ≥ 2.1.330: open the panel with the prompt prefilled.
        await vscode.commands.executeCommand('claude-vscode.sidebar.open', { prompt });
        return;
      } catch {
        // older extension: fall through to its URI handler
      }
      const ok = await vscode.env.openExternal(
        vscode.Uri.parse(
          `${vscode.env.uriScheme}://anthropic.claude-code/open?prompt=${encodeURIComponent(prompt)}`,
        ),
      );
      if (ok) return;
    }
    const claude = onPath('claude');
    if (claude) {
      // Run the CLI directly (no shell): the prompt is one argument, so nothing needs quoting.
      const terminal = vscode.window.createTerminal({
        name: 'Claude Code',
        shellPath: claude,
        shellArgs: [prompt],
        cwd,
      });
      terminal.show();
      return;
    }
  }
  if (
    (agent === 'opencode' || agent === 'codex' || agent === 'gemini') &&
    (await handOffToCli(agent, prompt, cwd))
  ) {
    return;
  }
  if (agent === 'copilot' && vscode.extensions.getExtension(COPILOT_CHAT_EXTENSION)) {
    try {
      // Internal command (not public API): prefill agent mode without sending.
      await vscode.commands.executeCommand('workbench.action.chat.open', {
        query: prompt,
        mode: 'agent',
        isPartialQuery: true,
      });
      return;
    } catch {
      // fall back to the clipboard
    }
  }
  await vscode.env.clipboard.writeText(prompt);
  void vscode.window.showInformationMessage(
    'RasterKick: prompt copied to the clipboard. Paste it into your agent.',
  );
}

// ── MCP server registration ─────────────────────────────────────────────────────────────

/**
 * Stable copy of the MCP server script, so agent configs survive extension updates (the
 * extension directory name contains the version).
 */
export function stableMcpScript(extensionUri: vscode.Uri): string {
  const source = vscode.Uri.joinPath(extensionUri, 'dist', 'mcp.mjs').fsPath;
  const dir = join(rasterkickConfigDir(), 'mcp');
  const target = join(dir, 'rasterkick-mcp.mjs');
  try {
    const fresh =
      !existsSync(target) ||
      statSync(target).size !== statSync(source).size ||
      !readFileSync(target).equals(readFileSync(source));
    if (fresh) {
      mkdirSync(dir, { recursive: true });
      copyFileSync(source, target);
    }
  } catch {
    return source;
  }
  return target;
}

/** How an external agent should start the server: `node` if available, else VS Code's runtime as Node. */
export function mcpCommand(script: string): {
  command: string;
  args: string[];
  env?: Record<string, string>;
} {
  if (onPath('node')) return { command: 'node', args: [script] };
  return { command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

function run(file: string, args: string[], cwd: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, timeout: 30_000 }, (err, stdout, stderr) => {
      const code = err ? ((err as { code?: number }).code ?? 1) : 0;
      resolve({ code: typeof code === 'number' ? code : 1, out: `${stdout}${stderr}` });
    });
  });
}

/** Registers the RasterKick MCP server with Claude Code for this workspace (asks first). */
async function configureClaudeCode(
  folder: vscode.WorkspaceFolder,
  extensionUri: vscode.Uri,
  log: AgentLog,
): Promise<void> {
  const { command, args, env } = mcpCommand(stableMcpScript(extensionUri));
  const claude = onPath('claude');
  if (claude && !env) {
    const cli = ['mcp', 'add', '--scope', 'local', 'rasterkick', '--', command, ...args];
    const ok = await vscode.window.showInformationMessage(
      'Register the RasterKick MCP server with Claude Code for this project?',
      {
        modal: true,
        detail: `Runs:\n  claude ${cli.join(' ')}\n\n"local" scope: stored in your Claude Code config for this folder only, nothing is written to the repository.`,
      },
      'Register',
    );
    if (ok !== 'Register') return;
    await run(claude, ['mcp', 'remove', '--scope', 'local', 'rasterkick'], folder.uri.fsPath); // replace an older entry
    const r = await run(claude, cli, folder.uri.fsPath);
    log.note(`claude ${cli.join(' ')} → exit ${r.code}`);
    if (r.code === 0)
      void vscode.window.showInformationMessage(
        'RasterKick: Claude Code can now use the rk_* tools in this project.',
      );
    else
      void vscode.window.showErrorMessage(`RasterKick: claude mcp add failed: ${r.out.trim().slice(0, 300)}`);
    return;
  }

  // No CLI: write the project's .mcp.json (also read by Copilot), with explicit consent and a preview.
  const path = join(folder.uri.fsPath, '.mcp.json');
  let current: { mcpServers?: Record<string, unknown> } = {};
  if (existsSync(path)) {
    try {
      current = JSON.parse(readFileSync(path, 'utf8')) as typeof current;
    } catch {
      void vscode.window.showErrorMessage(
        'RasterKick: .mcp.json exists but is not valid JSON; not touching it.',
      );
      return;
    }
  }
  const entry = { type: 'stdio', command, args, ...(env ? { env } : {}) };
  const next = { ...current, mcpServers: { ...(current.mcpServers ?? {}), rasterkick: entry } };
  const ok = await vscode.window.showInformationMessage(
    `Add RasterKick to ${vscode.workspace.asRelativePath(path)}?`,
    {
      modal: true,
      detail: `${JSON.stringify({ rasterkick: entry }, null, 2)}\n\nThe path is specific to this machine; do not commit it if others use the repository.`,
    },
    'Write .mcp.json',
  );
  if (ok !== 'Write .mcp.json') return;
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  log.note(`wrote ${path}`);
  void vscode.window.showInformationMessage(
    'RasterKick: added to .mcp.json. Restart Claude Code to pick it up.',
  );
}

/** "RasterKick: Configure Agents": registers the MCP server for the picked agent. */
export async function configureAgents(extensionUri: vscode.Uri, log: AgentLog): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const detected = new Set(detectAgents());
  interface Item extends vscode.QuickPickItem {
    run: () => Promise<void>;
  }
  const items: Item[] = [
    {
      label: `${detected.has('claude-code') ? '$(check)' : '$(circle-slash)'} Claude Code`,
      description: detected.has('claude-code') ? 'detected' : 'not detected',
      detail: 'Register the rk_* tools (claude mcp add --scope local, or .mcp.json)',
      run: async () => {
        if (!folder) {
          void vscode.window.showWarningMessage('RasterKick: open a folder first.');
          return;
        }
        await configureClaudeCode(folder, extensionUri, log);
      },
    },
    {
      label: `${detected.has('copilot') ? '$(check)' : '$(circle-slash)'} GitHub Copilot`,
      description: detected.has('copilot') ? 'detected' : 'not detected',
      detail:
        'Nothing to configure: VS Code gets the rk_* tools from RasterKick automatically (agent mode → tools)',
      run: async () => {
        void vscode.window.showInformationMessage(
          'RasterKick registers its MCP server with VS Code directly. In Copilot Chat agent mode, open the tools picker to see "RasterKick".',
        );
      },
    },
    ...(Object.keys(CLI_AGENTS) as CliAgentId[]).map((id): Item => ({
      label: `${detected.has(id) ? '$(check)' : '$(circle-slash)'} ${CLI_AGENTS[id].label}`,
      description: detected.has(id) ? 'detected' : 'CLI not on PATH',
      detail: detected.has(id)
        ? `Register the rk_* tools (${CLI_AGENTS[id].exe} mcp add, this project)`
        : id === 'codex'
          ? 'Copy the [mcp_servers.rasterkick] entry for ~/.codex/config.toml'
          : `Add RasterKick to ${id === 'opencode' ? 'opencode.json' : '.gemini/settings.json'} (after a preview)`,
      run: async () => {
        if (!folder) {
          void vscode.window.showWarningMessage('RasterKick: open a folder first.');
          return;
        }
        await configureCliAgent(id, folder, mcpCommand(stableMcpScript(extensionUri)), log);
      },
    })),
    {
      label: '$(copy) Other agent (Cursor/Grok Build, Cline, Kilo Code, …)',
      detail: 'Copy the command that starts the RasterKick MCP server (stdio)',
      run: async () => {
        const { command, args, env } = mcpCommand(stableMcpScript(extensionUri));
        const line = `${env ? 'ELECTRON_RUN_AS_NODE=1 ' : ''}${[command, ...args].map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`;
        await vscode.env.clipboard.writeText(line);
        void vscode.window.showInformationMessage(
          `RasterKick: copied "${line}". Add it as a stdio MCP server in your agent.`,
        );
      },
    },
  ];
  const pick = await vscode.window.showQuickPick(items, { title: 'RasterKick: connect an AI agent' });
  await pick?.run();
}
