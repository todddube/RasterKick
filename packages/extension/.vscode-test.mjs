// Config for @vscode/test-cli: downloads VS Code, opens the fixtures folder, runs the smoke tests.
import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
  files: 'test/**/*.test.cjs',
  workspaceFolder: './test/fixtures',
  // Lowest supported engine and current stable; keeps us honest about `engines.vscode`.
  version: process.env.VSCODE_TEST_VERSION ?? 'stable',
  launchArgs: ['--disable-extensions'],
  mocha: { timeout: 60_000 },
});
