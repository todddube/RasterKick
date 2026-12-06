// Bundles the extension (Node, CommonJS) and the Setup panel webview (browser, ESM).
// @rasterkick/core is bundled from source.
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const watch = process.argv.includes('--watch');
const require = createRequire(import.meta.url);

const extension = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode'],
  sourcemap: true,
  minify: !watch,
  logLevel: 'info',
};

const webview = {
  entryPoints: ['src/webview/setup.ts', 'src/webview/c64view.ts', 'src/webview/memorymap.ts'],
  bundle: true,
  outdir: 'dist/webview',
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  sourcemap: watch,
  minify: !watch,
  logLevel: 'info',
};

// The MCP server agents start (stdio). ESM for top-level await; `require` shim for CJS deps.
const pkg = JSON.parse(await (await import('node:fs/promises')).readFile('package.json', 'utf8'));
const mcp = {
  entryPoints: ['src/mcp/server.ts'],
  bundle: true,
  outfile: 'dist/mcp.mjs',
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: false,
  minify: !watch,
  logLevel: 'info',
  define: { RASTERKICK_VERSION: JSON.stringify(pkg.version) },
  banner: {
    js: "import { createRequire as __rkRequire } from 'node:module'; const require = __rkRequire(import.meta.url);",
  },
};

// The language server, started by the extension over IPC.
const server = {
  entryPoints: ['../language-server/src/server.ts'],
  bundle: true,
  outfile: 'dist/server.js',
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  minify: !watch,
  logLevel: 'info',
};

// Static webview assets: our stylesheet and the codicon font used by <vscode-icon>.
function copyAssets() {
  mkdirSync('dist/webview', { recursive: true });
  cpSync('src/webview/setup.css', 'dist/webview/setup.css');
  cpSync('src/webview/c64view.css', 'dist/webview/c64view.css');
  cpSync('src/webview/memorymap.css', 'dist/webview/memorymap.css');
  // The agent skills (spec §7), for "Install Agent Skills".
  cpSync('../agent-plugin/skills', 'dist/skills', {
    recursive: true,
    filter: (src) => !/(\.DS_Store|__pycache__)/.test(src),
  });
  const codicons = dirname(require.resolve('@vscode/codicons/dist/codicon.css'));
  for (const f of ['codicon.css', 'codicon.ttf']) cpSync(join(codicons, f), join('dist/webview', f));
}

copyAssets();
if (watch) {
  for (const options of [extension, webview, mcp, server]) await (await esbuild.context(options)).watch();
} else {
  await Promise.all([
    esbuild.build(extension),
    esbuild.build(webview),
    esbuild.build(mcp),
    esbuild.build(server),
  ]);
}
