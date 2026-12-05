/**
 * Kick Assembler build runner (B1–B4). Asynchronous, never uses a shell, never empties the
 * output directory (the installed kickass-c64 extension deletes all of bin/ by default; B3).
 *
 * Errors come from `-asminfo errors|files` (structured: severity, exact range, absolute file
 * path, errors in imported files included), not from scraping the human-readable log.
 */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, delimiter, extname, isAbsolute, join, resolve } from 'node:path';
import { extractAsmInfoBlock, parseAsmInfo, type AsmInfoProblem } from './asminfo';

export interface BuildRequest {
  readonly java: string;
  readonly kickassJar: string;
  /** Extra jars (KickAss plugins) appended to the class path. */
  readonly classpath?: readonly string[];
  /** Working directory; KickAss.cfg's `-libdir .` is relative to it. */
  readonly projectDir: string;
  /** Entry source file (absolute, or relative to projectDir). */
  readonly main: string;
  /** Output directory (absolute, or relative to projectDir). */
  readonly outDir: string;
  /** Emit `-debugdump` (.dbg) and `-vicesymbols` (.vs) for debuggers. */
  readonly debugArtifacts: boolean;
  readonly libdirs?: readonly string[];
  /** Preprocessor symbols: `-define NAME`. */
  readonly defines?: readonly string[];
  /** Appended last, so they override everything else. */
  readonly extraArgs?: readonly string[];
}

export interface MemoryBlock {
  readonly segment: string;
  readonly start: number;
  readonly end: number;
  readonly name: string;
}

export interface BuildResult {
  readonly ok: boolean;
  readonly exitCode: number | null;
  readonly durationMs: number;
  /** Executable + args, for logs and for "copy command". */
  readonly command: readonly string[];
  readonly problems: readonly AsmInfoProblem[];
  /** Absolute paths of produced artifacts (undefined when not produced). */
  readonly prg: string | undefined;
  readonly dbg: string | undefined;
  readonly vs: string | undefined;
  readonly memoryMap: readonly MemoryBlock[];
  /** Output of `.print` and other non-noise lines. */
  readonly messages: readonly string[];
  readonly stdout: string;
  readonly stderr: string;
}

export function absoluteIn(dir: string, path: string): string {
  return isAbsolute(path) ? path : resolve(dir, path);
}

/** The KickAss command line for a request (exported for tests and the "show command" action). */
export function buildCommand(req: BuildRequest): string[] {
  const outDir = absoluteIn(req.projectDir, req.outDir);
  const classpath = [req.kickassJar, ...(req.classpath ?? [])].join(delimiter);
  const args = [
    '-cp',
    classpath,
    'kickass.KickAssembler',
    absoluteIn(req.projectDir, req.main),
    '-odir',
    outDir,
    '-showmem',
    '-asminfo',
    'errors|files',
    '-asminfotostdout',
  ];
  if (req.debugArtifacts) args.push('-debugdump', '-vicesymbols');
  for (const dir of req.libdirs ?? []) args.push('-libdir', absoluteIn(req.projectDir, dir));
  for (const name of req.defines ?? []) args.push('-define', name);
  args.push(...(req.extraArgs ?? []));
  return [req.java, ...args];
}

// Lines KickAss prints on every build; whatever is left is .print output or a message worth showing.
const NOISE =
  /^\/\/|^parsing$|^flex pass \d+$|^Output pass$|^Output dir:|^Writing |^Memory Map$|^-+$|^\S.*-segment:$|^ {2}\$[0-9a-f]{4}-\$[0-9a-f]{4} /i;

export function parseMemoryMap(stdout: string): MemoryBlock[] {
  const blocks: MemoryBlock[] = [];
  const start = stdout.indexOf('Memory Map');
  if (start < 0) return blocks;
  let segment = 'Default';
  for (const line of stdout.slice(start).split(/\r?\n/)) {
    if (line.startsWith('### ASMINFO')) break;
    const seg = /^(\S.*)-segment:$/.exec(line);
    if (seg?.[1]) {
      segment = seg[1];
      continue;
    }
    const m = /^ {2}\$([0-9a-f]{4})-\$([0-9a-f]{4}) (.*)$/i.exec(line);
    if (m?.[1] && m[2]) {
      blocks.push({
        segment,
        start: Number.parseInt(m[1], 16),
        end: Number.parseInt(m[2], 16),
        name: m[3] ?? '',
      });
    }
  }
  return blocks;
}

/** Interprets KickAss output. Pure: exported for golden-file tests. */
export function interpretBuildOutput(
  req: BuildRequest,
  stdout: string,
  stderr: string,
  exitCode: number | null,
  exists: (path: string) => boolean = existsSync,
): Omit<BuildResult, 'durationMs' | 'command'> {
  const outDir = absoluteIn(req.projectDir, req.outDir);
  const main = absoluteIn(req.projectDir, req.main);
  const block = extractAsmInfoBlock(stdout);
  const problems: AsmInfoProblem[] = block ? [...parseAsmInfo(block).problems] : [];

  const ok = exitCode === 0 && !problems.some((p) => p.severity === 'error');
  if (!ok && problems.length === 0) {
    // Java missing, file not found, crash: no structured info. Surface the tail of the output.
    const tail = (stderr.trim() || stdout.trim()).split(/\r?\n/).slice(-3).join(' ').trim();
    problems.push({
      severity: 'error',
      file: main,
      line1: 1,
      col1: 1,
      line2: 1,
      col2: 1,
      message: tail || `Kick Assembler exited with code ${String(exitCode)}`,
    });
  }

  const written = /^Writing prg file: (.+)$/m.exec(stdout)?.[1]?.trim();
  const prgPath = written ? absoluteIn(outDir, written) : undefined;
  const base = basename(main, extname(main));
  const artifact = (ext: string): string | undefined => {
    const p = join(outDir, base + ext);
    return ok && exists(p) ? p : undefined;
  };

  const beforeInfo = block ? stdout.slice(0, stdout.indexOf('### ASMINFO START ###')) : stdout;
  const errorLog = beforeInfo.indexOf('Got ') >= 0 ? beforeInfo.indexOf('Got ') : beforeInfo.length;
  const messages = beforeInfo
    .slice(0, errorLog)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '' && !NOISE.test(l))
    .map((l) => l.trim());

  return {
    ok,
    exitCode,
    problems,
    prg: ok && prgPath && exists(prgPath) ? prgPath : undefined,
    dbg: req.debugArtifacts ? artifact('.dbg') : undefined,
    vs: req.debugArtifacts ? artifact('.vs') : undefined,
    memoryMap: parseMemoryMap(stdout),
    messages,
    stdout,
    stderr,
  };
}

export interface BuildRunOptions {
  readonly signal?: AbortSignal;
  /** Streams raw output as it arrives (for the output channel / task terminal). */
  readonly onOutput?: (chunk: string) => void;
}

/** Runs a build. Never rejects for build failures; rejects only if aborted. */
export async function runBuild(req: BuildRequest, opts: BuildRunOptions = {}): Promise<BuildResult> {
  const command = buildCommand(req);
  const started = Date.now();
  const outDir = absoluteIn(req.projectDir, req.outDir);
  const base = basename(req.main, extname(req.main));

  // B3: only remove RasterKick's own stale artifacts, never the whole directory.
  if (!req.debugArtifacts) {
    await Promise.all(['.dbg', '.vs'].map((ext) => rm(join(outDir, base + ext), { force: true })));
  }

  const [exe, ...args] = command;
  return new Promise<BuildResult>((resolvePromise, reject) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(exe ?? 'java', args, { cwd: req.projectDir, shell: false, windowsHide: true });
    const onAbort = (): void => {
      child.kill();
      reject(new Error('Build cancelled'));
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      stdout += d;
      opts.onOutput?.(d);
    });
    child.stderr.on('data', (d: string) => {
      stderr += d;
      opts.onOutput?.(d);
    });
    child.on('error', (err) => {
      opts.signal?.removeEventListener('abort', onAbort);
      const interpreted = interpretBuildOutput(req, stdout, `${stderr}\n${err.message}`, null);
      resolvePromise({ ...interpreted, durationMs: Date.now() - started, command });
    });
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) return;
      const interpreted = interpretBuildOutput(req, stdout, stderr, code);
      resolvePromise({ ...interpreted, durationMs: Date.now() - started, command });
    });
  });
}
