import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({}));
const { codexToml, mcpAddArgs, withRasterKick } = await import('../src/ai/cliAgents');

const launch = { command: '/usr/bin/node', args: ['/home/u/.config/rasterkick/mcp/rasterkick-mcp.mjs'] };
const electron = { command: '/Apps/Code', args: ['/x/mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } };

describe('terminal agent adapters', () => {
  it('builds each CLI\'s own "mcp add" command', () => {
    expect(mcpAddArgs('opencode', launch)).toEqual([
      'mcp',
      'add',
      'rasterkick',
      '--',
      ...[launch.command, ...launch.args],
    ]);
    expect(mcpAddArgs('codex', electron)).toEqual([
      'mcp',
      'add',
      'rasterkick',
      '--env',
      'ELECTRON_RUN_AS_NODE=1',
      '--',
      '/Apps/Code',
      '/x/mcp.mjs',
    ]);
    expect(mcpAddArgs('gemini', electron)).toEqual([
      'mcp',
      'add',
      'rasterkick',
      '/Apps/Code',
      '/x/mcp.mjs',
      '--env',
      'ELECTRON_RUN_AS_NODE=1',
    ]);
  });

  it('writes OpenCode V2 (mcp.servers) and Gemini (mcpServers) entries, keeping other settings', () => {
    const oc = withRasterKick('opencode', { theme: 'x', mcp: { servers: { other: {} } } }, electron);
    expect(oc).toMatchObject({
      theme: 'x',
      mcp: {
        servers: {
          other: {},
          rasterkick: {
            type: 'local',
            command: ['/Apps/Code', '/x/mcp.mjs'],
            environment: { ELECTRON_RUN_AS_NODE: '1' },
          },
        },
      },
    });
    expect(withRasterKick('gemini', { mcpServers: { a: 1 } }, launch)).toEqual({
      mcpServers: { a: 1, rasterkick: { command: launch.command, args: launch.args } },
    });
  });

  it('renders the Codex TOML table', () => {
    expect(codexToml(electron)).toBe(
      '[mcp_servers.rasterkick]\ncommand = "/Apps/Code"\nargs = ["/x/mcp.mjs"]\n\n[mcp_servers.rasterkick.env]\nELECTRON_RUN_AS_NODE = "1"\n',
    );
  });
});
