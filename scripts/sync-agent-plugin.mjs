// Refreshes packages/agent-plugin from its sources (run by `npm run build`):
// - mcp/rasterkick-mcp.mjs: the MCP server bundle from packages/extension/dist/mcp.mjs;
// - skills/c64-*: a snapshot of the c64-agent-kit skills (the source of truth, spec §7), when
//   that repository is checked out next to this one (../c64-agent-kit); else the snapshot stays.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const plugin = join(root, 'packages', 'agent-plugin');

const bundle = join(root, 'packages', 'extension', 'dist', 'mcp.mjs');
if (!existsSync(bundle)) {
  console.error('sync-agent-plugin: build the extension first (dist/mcp.mjs missing)');
  process.exit(1);
}
mkdirSync(join(plugin, 'mcp'), { recursive: true });
cpSync(bundle, join(plugin, 'mcp', 'rasterkick-mcp.mjs'));

const kit = join(root, '..', 'c64-agent-kit');
if (existsSync(join(kit, 'skills'))) {
  const skip = (src) => !/(^|\/)(\.DS_Store|__pycache__)(\/|$)/.test(src);
  for (const name of readdirSync(join(kit, 'skills'))) {
    if (!name.startsWith('c64-')) continue;
    rmSync(join(plugin, 'skills', name), { recursive: true, force: true });
    cpSync(join(kit, 'skills', name), join(plugin, 'skills', name), { recursive: true, filter: skip });
  }
  let commit = 'unknown';
  try {
    commit = execFileSync('git', ['-C', kit, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    // not a git checkout
  }
  writeFileSync(
    join(plugin, 'skills', 'SOURCE.md'),
    `# Skill sources\n\nThe \`c64-*\` skills are a snapshot of [c64-agent-kit](https://github.com/todddube/c64-agent-kit) (MIT, RetroDubTRVA) at commit \`${commit}\`, copied by \`scripts/sync-agent-plugin.mjs\`. Edit them there.\n\n\`rasterkick-workflows\` is RasterKick's own.\n`,
  );
  console.log(`sync-agent-plugin: MCP bundle + c64-agent-kit skills @ ${commit}`);
} else {
  console.log(
    'sync-agent-plugin: MCP bundle (c64-agent-kit not found next to this repo; skills snapshot kept)',
  );
}
