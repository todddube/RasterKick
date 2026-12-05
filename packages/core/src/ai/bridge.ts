/**
 * The local bridge between the RasterKick MCP server (a stdio process an agent starts) and the
 * running VS Code window (spec/04-ai-agents.md §6 "Bridge security").
 *
 * - The extension listens on a Unix socket / Windows named pipe and writes a discovery file
 *   per workspace folder: `<config>/rasterkick/bridge/<sha1(folder)>.json`, mode 0600, holding
 *   the socket path, a random token and its pid.
 * - The MCP process finds the discovery file for its working directory (walking up), connects,
 *   authenticates with the token, and forwards tool calls as newline-delimited JSON.
 * - No TCP port, loopback or otherwise, and no shell/exec method on the bridge.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const BRIDGE_PROTOCOL = 1;

export interface BridgeDiscovery {
  readonly protocol: number;
  readonly socket: string;
  readonly token: string;
  readonly pid: number;
  readonly folders: readonly string[];
  readonly extensionVersion: string;
}

export interface BridgeRequest {
  readonly id: number;
  readonly method: string;
  readonly params?: Record<string, unknown>;
  /** Required on the first request of a connection (`hello`). */
  readonly token?: string;
}

export type BridgeResponse =
  | { readonly id: number; readonly result: unknown }
  | { readonly id: number; readonly error: { readonly message: string } };

export function rasterkickConfigDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') return join(env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'rasterkick');
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'rasterkick');
}

/** Stable id of a workspace folder path (case-insensitive on Windows and macOS). */
export function folderKey(folder: string, platform: NodeJS.Platform = process.platform): string {
  const normalized = resolve(folder);
  const key = platform === 'linux' ? normalized : normalized.toLowerCase();
  return createHash('sha1').update(key).digest('hex').slice(0, 16);
}

export function discoveryPath(folder: string, configDir = rasterkickConfigDir()): string {
  return join(configDir, 'bridge', `${folderKey(folder)}.json`);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Finds the bridge of a live VS Code window whose workspace contains `cwd`.
 * `RASTERKICK_BRIDGE` (set by the extension when VS Code itself launches the server) wins.
 */
export function findBridge(cwd: string, env: NodeJS.ProcessEnv = process.env): BridgeDiscovery | undefined {
  const read = (path: string): BridgeDiscovery | undefined => {
    try {
      const d = JSON.parse(readFileSync(path, 'utf8')) as BridgeDiscovery;
      return d.protocol === BRIDGE_PROTOCOL && alive(d.pid) ? d : undefined;
    } catch {
      return undefined;
    }
  };
  if (env.RASTERKICK_BRIDGE) {
    const d = read(env.RASTERKICK_BRIDGE);
    if (d) return d;
  }
  const configDir = rasterkickConfigDir(env);
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const d = read(discoveryPath(dir, configDir));
    if (d) return d;
    if (dirname(dir) === dir) return undefined;
  }
}
