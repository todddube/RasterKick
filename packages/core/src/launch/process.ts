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
      if (!running || child.pid === undefined) return;
      try {
        // Detached on POSIX: kill the whole process group (the VICE bin/ wrapper starts a child).
        if (process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM');
        else child.kill();
      } catch {
        child.kill();
      }
    },
  };
}
