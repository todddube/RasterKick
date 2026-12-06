/** The agent plugin ships the current MCP server and valid skills. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const plugin = join(root, 'packages', 'agent-plugin');
const hash = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');

describe('agent plugin', () => {
  it.skipIf(!existsSync(join(root, 'packages', 'extension', 'dist', 'mcp.mjs')))(
    'bundles the MCP server that was just built (run npm run build, then commit)',
    () => {
      expect(hash(join(plugin, 'mcp', 'rasterkick-mcp.mjs'))).toBe(
        hash(join(root, 'packages', 'extension', 'dist', 'mcp.mjs')),
      );
    },
  );

  it('has a manifest, the MCP config and a marketplace entry that agree', () => {
    const manifest = JSON.parse(readFileSync(join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')) as {
      name: string;
      version: string;
    };
    const market = JSON.parse(readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8')) as {
      plugins: { name: string; source: string; version: string }[];
    };
    const ext = JSON.parse(readFileSync(join(root, 'packages', 'extension', 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(market.plugins[0]).toMatchObject({
      name: manifest.name,
      source: './packages/agent-plugin',
      version: manifest.version,
    });
    expect(manifest.version).toBe(ext.version);
    const mcp = JSON.parse(readFileSync(join(plugin, '.mcp.json'), 'utf8')) as {
      mcpServers: Record<string, { args: string[] }>;
    };
    expect(mcp.mcpServers.rasterkick?.args[0]).toBe('${CLAUDE_PLUGIN_ROOT}/mcp/rasterkick-mcp.mjs');
  });

  it('has skills with a name and a description', () => {
    const skills = readdirSync(join(plugin, 'skills'), { withFileTypes: true }).filter((d) =>
      d.isDirectory(),
    );
    expect(skills.map((d) => d.name)).toContain('rasterkick-workflows');
    for (const d of skills) {
      const text = readFileSync(join(plugin, 'skills', d.name, 'SKILL.md'), 'utf8');
      expect(text, d.name).toMatch(new RegExp(`^---\\nname: ${d.name}\\ndescription: .{40,}`, 's'));
    }
  });
});
