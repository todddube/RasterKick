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
  entryPoints: ['src/webview/setup.ts'],
  bundle: true,
  outfile: 'dist/webview/setup.js',
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  sourcemap: watch,
  minify: !watch,
  logLevel: 'info',
};

// Static webview assets: our stylesheet and the codicon font used by <vscode-icon>.
function copyAssets() {
  mkdirSync('dist/webview', { recursive: true });
  cpSync('src/webview/setup.css', 'dist/webview/setup.css');
  const codicons = dirname(require.resolve('@vscode/codicons/dist/codicon.css'));
  for (const f of ['codicon.css', 'codicon.ttf']) cpSync(join(codicons, f), join('dist/webview', f));
}

copyAssets();
if (watch) {
  for (const options of [extension, webview]) await (await esbuild.context(options)).watch();
} else {
  await Promise.all([esbuild.build(extension), esbuild.build(webview)]);
}
