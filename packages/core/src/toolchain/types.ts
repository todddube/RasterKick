/**
 * Pure type definitions with no Node.js dependency, importable from browser code (the Setup
 * panel webview) via `@rasterkick/core/types`.
 */

export type OsKey = 'osx' | 'windows' | 'linux';

export type ToolKey =
  'java' | 'kickass_jar' | 'x64sc' | 'c1541' | 'petcat' | 'exomizer' | 'regenerator' | 'retrodebugger';

export type ToolSource = 'setting' | 'env' | 'shared-config' | 'path' | 'search';
