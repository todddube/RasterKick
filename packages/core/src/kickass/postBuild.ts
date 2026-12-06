/**
 * Post-build steps (spec B5): commands from `rasterkick.json` → `postBuild`, run in order after
 * a successful build. No shell: `run` is a known tool (exomizer, c1541, petcat…), a program on
 * PATH, or a path relative to the project; `args` may use ${prg} ${dbg} ${vs} ${name} ${outDir}
 * ${projectDir} ${video}.
 */
import { spawn } from 'node:child_process';
import { basename, dirname, extname, isAbsolute, resolve } from 'node:path';
import type { VideoStandard } from '../c64/timing';
import type { PostBuildStep } from '../project/project';

export interface PostBuildVars {
  readonly prg: string;
  readonly dbg?: string;
  readonly vs?: string;
  readonly projectDir: string;
  readonly video: VideoStandard;
}

export interface PostBuildResult {
  readonly step: PostBuildStep;
  readonly command: readonly string[];
  readonly code: number | null;
  readonly output: string;
  readonly durationMs: number;
}

export function expandPostBuildArgs(args: readonly string[], vars: PostBuildVars): string[] {
  const table: Record<string, string | undefined> = {
    prg: vars.prg,
    dbg: vars.dbg,
    vs: vars.vs,
    name: basename(vars.prg, extname(vars.prg)),
    outDir: dirname(vars.prg),
    projectDir: vars.projectDir,
    video: vars.video,
  };
  return args.map((a) => a.replace(/\$\{(\w+)\}/g, (whole, key: string) => table[key] ?? whole));
}

/**
 * Runs the steps in order and stops at the first that fails.
 * @param resolveTool turns `run` into an executable: a RasterKick tool or PATH lookup; undefined → as given
 */
export async function runPostBuild(
  steps: readonly PostBuildStep[],
  vars: PostBuildVars,
  resolveTool: (name: string) => string | undefined,
  onOutput: (text: string) => void = () => undefined,
  signal?: AbortSignal,
): Promise<PostBuildResult[]> {
  const results: PostBuildResult[] = [];
  for (const step of steps) {
    const exe =
      resolveTool(step.run) ??
      (step.run.includes('/') || step.run.includes('\\')
        ? isAbsolute(step.run)
          ? step.run
          : resolve(vars.projectDir, step.run)
        : step.run);
    const args = expandPostBuildArgs(step.args ?? [], vars);
    const started = Date.now();
    onOutput(`▶ ${step.name ?? step.run}: ${[exe, ...args].join(' ')}\n`);
    const { code, output } = await new Promise<{ code: number | null; output: string }>((done) => {
      let output = '';
      const child = spawn(exe, args, { cwd: vars.projectDir, shell: false, windowsHide: true });
      const take = (d: Buffer): void => {
        const t = d.toString('utf8');
        output += t;
        onOutput(t);
      };
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      child.on('error', (e) => {
        output += `${e.message}\n`;
        onOutput(`${e.message}\n`);
        done({ code: null, output });
      });
      child.on('close', (c) => done({ code: c, output }));
      signal?.addEventListener('abort', () => child.kill(), { once: true });
    });
    results.push({ step, command: [exe, ...args], code, output, durationMs: Date.now() - started });
    if (code !== 0) break;
  }
  return results;
}

/** Ready-made steps for "Add Post-Build Step". */
export const POST_BUILD_PRESETS: readonly { label: string; detail: string; step: PostBuildStep }[] = [
  {
    label: 'Pack with exomizer',
    detail: 'A self-extracting, smaller program: bin/<name>-packed.prg (starts at the BASIC SYS address)',
    step: {
      name: 'pack',
      run: 'exomizer',
      args: ['sfx', 'sys', '-q', '-o', '${outDir}/${name}-packed.prg', '${prg}'],
    },
  },
  {
    label: 'Make a .d64 disk image',
    detail: 'bin/<name>.d64 with the program on it (VICE c1541)',
    step: {
      name: 'disk',
      run: 'c1541',
      args: ['-format', '${name},rk', 'd64', '${outDir}/${name}.d64', '-write', '${prg}', '${name}'],
    },
  },
];
