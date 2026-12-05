/**
 * The tool config shared with c64-agent-kit's `c64.py` (spike S7, resolved 2026-12-05).
 *
 * c64.py stores discovered tool paths in `$XDG_CONFIG_HOME/c64-agent-kit/config.json`
 * (`%APPDATA%\c64-agent-kit\config.json` on Windows) and honours `C64_<KEY>` environment
 * variables. RasterKick reads and (only with the user's consent) writes the same file, so
 * the human's editor and the agent's scripts never disagree about which tools to use.
 * Keys c64.py does not know (e.g. `retrodebugger`) are ignored by it.
 */
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, posix, win32 } from 'node:path';

import type { ToolKey } from './types';

export type { ToolKey } from './types';

export type SharedToolConfig = Partial<Record<ToolKey, string>> & Record<string, unknown>;

export function sharedConfigPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  // Join with the target platform's rules (not the host's), so the result is right in tests too.
  if (platform === 'win32') {
    const base = env.APPDATA ?? win32.join(homedir(), 'AppData', 'Roaming');
    return win32.join(base, 'c64-agent-kit', 'config.json');
  }
  return posix.join(env.XDG_CONFIG_HOME ?? posix.join(homedir(), '.config'), 'c64-agent-kit', 'config.json');
}

/** Environment variable c64.py uses for a tool, e.g. `C64_KICKASS_JAR`. */
export function envVarFor(key: ToolKey): string {
  return `C64_${key.toUpperCase()}`;
}

export function readSharedConfigSync(path = sharedConfigPath()): SharedToolConfig {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed === 'object' && parsed !== null ? (parsed as SharedToolConfig) : {};
  } catch {
    return {};
  }
}

/**
 * Merges `updates` into the shared config file, preserving keys written by other tools.
 * Callers must have the user's consent: this file is used outside VS Code.
 */
export async function writeSharedConfig(
  updates: Partial<Record<ToolKey, string>>,
  path = sharedConfigPath(),
): Promise<SharedToolConfig> {
  let current: SharedToolConfig = {};
  try {
    current = JSON.parse(await readFile(path, 'utf8')) as SharedToolConfig;
  } catch {
    // missing or unreadable: start fresh
  }
  const next = { ...current, ...updates };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}
