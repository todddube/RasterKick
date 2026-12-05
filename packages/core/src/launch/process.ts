/**
 * Detached emulator processes. RasterKick keeps a handle to every emulator it starts so it
 * can replace or stop exactly that one (never `pkill x64sc`: the user may be running others).
 */
import { spawn, type ChildProcess } from 'node:child_process';

export interface LaunchedProcess {
  readonly pid: number | undefined;
  readonly command: readonly string[];
  /** Resolves with the exit code when the process ends. */
  readonly exited: Promise<number | null>;
  isRunning(): boolean;
  kill(): void;
}

export interface LaunchOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Receives stdout/stderr text (VICE logs a lot; RetroDebugger prints the -pass handshake). */
  readonly onOutput?: (chunk: string) => void;
}

export function launch(exe: string, args: readonly string[], opts: LaunchOptions = {}): LaunchedProcess {
  const child: ChildProcess = spawn(exe, [...args], {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    shell: false,
    detached: process.platform !== 'win32',
    windowsHide: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let running = true;
  const exited = new Promise<number | null>((resolve) => {
    child.on('error', (err) => {
      running = false;
      opts.onOutput?.(`Failed to start ${exe}: ${err.message}\n`);
      resolve(null);
    });
    child.on('exit', (code) => {
      running = false;
      resolve(code);
    });
  });
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (d: string) => opts.onOutput?.(d));
  child.stderr?.on('data', (d: string) => opts.onOutput?.(d));
  return {
    pid: child.pid,
    command: [exe, ...args],
    exited,
    isRunning: () => running,
    kill: () => {
      const pid = child.pid;
      if (pid === undefined) return;
      if (process.platform === 'win32') {
        if (running) child.kill();
        return;
      }
      // Detached on POSIX: signal the whole process group. On macOS the VICE bin/ wrapper runs
      // bash → VICE.sh → x64sc; the scripts exit on SIGTERM at once, but x64sc can ignore it
      // (e.g. while warping through autostart), so escalate to SIGKILL if the group survives.
      const groupAlive = (): boolean => {
        try {
          process.kill(-pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      if (!groupAlive()) return;
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        child.kill();
      }
      setTimeout(() => {
        if (groupAlive()) {
          try {
            process.kill(-pid, 'SIGKILL');
          } catch {
            // already gone
          }
        }
      }, 2000).unref();
    },
  };
}
