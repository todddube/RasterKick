/**
 * Version / health probes used by Doctor (A1). Every probe runs the tool with an argument
 * array (never a shell) and a timeout, and never throws: failures become `ok: false` with a
 * one-line reason the UI can show next to the path.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import type { ToolKey } from './sharedConfig';

export interface ProbeResult {
  readonly ok: boolean;
  readonly version?: string;
  /** Extra facts, e.g. `{ flavour: 'mcp-fork' }` for the VICE build with -mcpserver. */
  readonly details?: Readonly<Record<string, string>>;
  readonly problem?: string;
}

export interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: string;
}

/** Runs a command without a shell; resolves even on failure. */
export function run(
  file: string,
  args: readonly string[],
  opts: { timeoutMs?: number; cwd?: string } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      file,
      [...args],
      { timeout: opts.timeoutMs ?? 15_000, cwd: opts.cwd, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        const code =
          error && typeof (error as { code?: unknown }).code === 'number'
            ? (error as { code: number }).code
            : error
              ? null
              : 0;
        resolve({
          code,
          stdout: String(stdout),
          stderr: String(stderr),
          error: error && code === null ? error.message : undefined,
        });
      },
    );
  });
}

export function parseJavaVersion(output: string): string | undefined {
  return /version "([^"]+)"/.exec(output)?.[1];
}

export function parseKickAssVersion(output: string): string | undefined {
  return /Kick Assembler v(\d+(?:\.\d+)*)/i.exec(output)?.[1];
}

export function parseRetroDebuggerVersion(output: string): string | undefined {
  return (
    /Retro\s*Debugger v(\d+(?:\.\d+)*)/i.exec(output)?.[1] ??
    /C64 Debugger v(\d+(?:\.\d+)*)/i.exec(output)?.[1]
  );
}

export function parsePlistVersion(plistXml: string): string | undefined {
  return /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plistXml)?.[1];
}

export function parseViceVersion(output: string): string | undefined {
  return /VICE[^\d]*(\d+\.\d+(?:\.\d+)?)/.exec(output)?.[1];
}

/** Classifies a VICE build from its `-help` text (spike S8). */
export function viceFlavour(helpText: string): 'stock' | 'mcp-fork' {
  return /-mcpserver\b/.test(helpText) ? 'mcp-fork' : 'stock';
}

/** macOS: the `.app` bundle that contains `path`, if any. */
export function enclosingAppBundle(path: string): string | undefined {
  return /^(.*?\.app)(\/|$)/.exec(path)?.[1];
}

export async function isQuarantined(path: string, platform = process.platform): Promise<boolean> {
  if (platform !== 'darwin') return false;
  const target = enclosingAppBundle(path) ?? path;
  const r = await run('/usr/bin/xattr', ['-p', 'com.apple.quarantine', target], { timeoutMs: 5000 });
  return r.code === 0;
}

async function probeJava(java: string): Promise<ProbeResult> {
  const r = await run(java, ['-version']);
  const version = parseJavaVersion(r.stderr + r.stdout);
  if (!version)
    return { ok: false, problem: r.error ?? 'Not a working Java runtime (no version from java -version)' };
  return { ok: true, version };
}

async function probeKickAss(jar: string, java: string | undefined): Promise<ProbeResult> {
  if (!java) return { ok: false, problem: 'Needs Java to check' };
  // With no input file KickAss prints its banner and usage, then exits.
  const r = await run(java, ['-cp', jar, 'kickass.KickAssembler'], { timeoutMs: 20_000 });
  const version = parseKickAssVersion(r.stdout + r.stderr);
  return version
    ? { ok: true, version }
    : { ok: false, problem: 'Not a Kick Assembler jar (no version banner)' };
}

async function probeVice(x64sc: string, platform: NodeJS.Platform): Promise<ProbeResult> {
  let version: string | undefined;
  if (platform === 'darwin') {
    // `x64sc -version` fails through the macOS bin/ wrapper (argv[0] is NULL), so read the bundle version.
    const bundle = enclosingAppBundle(x64sc) ?? posix.join(posix.dirname(posix.dirname(x64sc)), 'VICE.app');
    try {
      version = parsePlistVersion(await readFile(join(bundle, 'Contents', 'Info.plist'), 'utf8'));
    } catch {
      // fall through to -version
    }
  }
  if (!version) {
    const v = await run(x64sc, ['-version'], { timeoutMs: 10_000 });
    version = parseViceVersion(v.stdout + v.stderr);
  }
  const help = await run(x64sc, ['-help'], { timeoutMs: 20_000, cwd: dirname(x64sc) });
  const helpText = help.stdout + help.stderr;
  if (!/-binarymonitor\b/.test(helpText)) {
    return { ok: false, version, problem: 'VICE without -binarymonitor (needs VICE 3.5 or later)' };
  }
  const flavour = viceFlavour(helpText);
  const details: Record<string, string> = { flavour };
  if (flavour === 'mcp-fork')
    details.note = 'Has an MCP server (-mcpserver, default port 6510 = same as -remotemonitor)';
  return { ok: true, version, details };
}

async function probeRetroDebugger(path: string): Promise<ProbeResult> {
  const r = await run(path, ['-version'], { timeoutMs: 10_000 });
  const version = parseRetroDebuggerVersion(r.stdout + r.stderr);
  return version ? { ok: true, version } : { ok: false, problem: r.error ?? 'No version from -version' };
}

/** Probes one tool. `java` is needed to check KickAss.jar. */
export async function probeTool(
  key: ToolKey,
  path: string,
  java?: string,
  platform: NodeJS.Platform = process.platform,
): Promise<ProbeResult> {
  switch (key) {
    case 'java':
      return probeJava(path);
    case 'kickass_jar':
      return probeKickAss(path, java);
    case 'x64sc':
      return probeVice(path, platform);
    case 'retrodebugger':
      return probeRetroDebugger(path);
    default:
      return { ok: true };
  }
}
