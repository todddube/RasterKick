/**
 * Project detection (A2) and `rasterkick.json` (A3).
 *
 * Rules, matching the C64-Projects conventions (research/01):
 *  1. The nearest `rasterkick.json` between the file and the workspace root defines the
 *     project; its `main` is the entry file.
 *  2. Otherwise the project is the file's own directory, and the main file is the first of:
 *     `main.asm` → `<dirname>.asm` (e.g. scroller/scroller.asm) → the only `.asm` in the
 *     directory → the active file itself (reported as `ambiguous`, so the UI can offer to
 *     write a rasterkick.json).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { VideoStandard } from '../c64/timing';

export const PROJECT_FILE = 'rasterkick.json';

export interface PostBuildStep {
  /** Shown in the output; optional. */
  readonly name?: string;
  /** A tool (exomizer, c1541, petcat…), a program on PATH, or a path relative to the project. */
  readonly run: string;
  readonly args?: readonly string[];
}

/** Contents of rasterkick.json. Every field is optional. */
export interface ProjectFile {
  readonly main?: string;
  readonly outDir?: string;
  readonly video?: VideoStandard;
  readonly libdirs?: readonly string[];
  readonly defines?: readonly string[];
  readonly kickassArgs?: readonly string[];
  readonly run?: { readonly target?: 'vice' | 'retrodebugger' | 'ultimate' | 'custom' };
  readonly debug?: { readonly backend?: 'vice' | 'retrodebugger' };
  readonly postBuild?: readonly PostBuildStep[];
}

export type MainReason = 'project-file' | 'main.asm' | 'dir-name' | 'only-asm' | 'active-file';

export interface Project {
  /** Absolute project directory: the build runs here (KickAss.cfg `-libdir .` is relative to it). */
  readonly dir: string;
  /** Absolute path of the entry source file. */
  readonly main: string;
  readonly mainReason: MainReason;
  /** True when the main file was only guessed (several .asm files, no main.asm). */
  readonly ambiguous: boolean;
  /** Parsed rasterkick.json, or undefined when there is none. */
  readonly config: ProjectFile | undefined;
  readonly configPath: string | undefined;
}

export class ProjectFileError extends Error {
  override readonly name = 'ProjectFileError';
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
  }
}

/** Validates the parsed JSON loosely: unknown keys are allowed, known keys must have the right type. */
export function parseProjectFile(text: string, path: string): ProjectFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new ProjectFileError(path, `invalid JSON (${(e as Error).message})`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ProjectFileError(path, 'must be a JSON object');
  }
  const obj = data as Record<string, unknown>;
  const str = (k: string): void => {
    if (obj[k] !== undefined && typeof obj[k] !== 'string')
      throw new ProjectFileError(path, `"${k}" must be a string`);
  };
  const strArr = (k: string): void => {
    const v = obj[k];
    if (v !== undefined && !(Array.isArray(v) && v.every((x) => typeof x === 'string'))) {
      throw new ProjectFileError(path, `"${k}" must be an array of strings`);
    }
  };
  str('main');
  str('outDir');
  strArr('libdirs');
  strArr('defines');
  strArr('kickassArgs');
  if (obj.video !== undefined && obj.video !== 'ntsc' && obj.video !== 'pal') {
    throw new ProjectFileError(path, '"video" must be "ntsc" or "pal"');
  }
  return obj as ProjectFile;
}

export interface DetectOptions {
  /** Stop searching for rasterkick.json above this directory (the workspace folder). */
  readonly workspaceRoot?: string;
  readonly fs?: {
    exists(path: string): boolean;
    readText(path: string): string;
    listAsm(dir: string): string[];
  };
}

const nodeFs = {
  exists: (p: string) => existsSync(p),
  readText: (p: string) => readFileSync(p, 'utf8'),
  listAsm: (d: string) => {
    try {
      return readdirSync(d).filter((n) => n.toLowerCase().endsWith('.asm'));
    } catch {
      return [];
    }
  },
};

function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Detects the project that `file` (absolute path of a source file) belongs to. */
export function detectProject(file: string, opts: DetectOptions = {}): Project {
  const fs = opts.fs ?? nodeFs;
  const fileDir = dirname(resolve(file));
  const root = opts.workspaceRoot ? resolve(opts.workspaceRoot) : undefined;

  // 1. nearest rasterkick.json, not above the workspace root
  for (let dir = fileDir; ; dir = dirname(dir)) {
    if (root && !isInside(dir, root)) break;
    const candidate = join(dir, PROJECT_FILE);
    if (fs.exists(candidate)) {
      const config = parseProjectFile(fs.readText(candidate), candidate);
      if (config.main) {
        return {
          dir,
          main: resolve(dir, config.main),
          mainReason: 'project-file',
          ambiguous: false,
          config,
          configPath: candidate,
        };
      }
      const guessed = guessMain(dir, file, fs);
      return { ...guessed, dir, config, configPath: candidate };
    }
    if (dirname(dir) === dir) break;
  }

  // 2. conventions in the file's own directory
  return { ...guessMain(fileDir, file, fs), dir: fileDir, config: undefined, configPath: undefined };
}

function guessMain(
  dir: string,
  activeFile: string,
  fs: NonNullable<DetectOptions['fs']>,
): Pick<Project, 'main' | 'mainReason' | 'ambiguous'> {
  const asm = fs.listAsm(dir);
  const byLower = new Map(asm.map((n) => [n.toLowerCase(), n]));
  const mainAsm = byLower.get('main.asm');
  if (mainAsm) return { main: join(dir, mainAsm), mainReason: 'main.asm', ambiguous: false };
  const named = byLower.get(`${basename(dir).toLowerCase()}.asm`);
  if (named) return { main: join(dir, named), mainReason: 'dir-name', ambiguous: false };
  const only = asm.length === 1 ? asm[0] : undefined;
  if (only) return { main: join(dir, only), mainReason: 'only-asm', ambiguous: false };
  return { main: resolve(activeFile), mainReason: 'active-file', ambiguous: asm.length > 1 };
}
