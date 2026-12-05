/**
 * Tool discovery (feature A1). Finds every candidate for each tool and says where it came
 * from, in this precedence order (spec/02-configuration.md):
 *
 *   1. explicit setting   2. C64_* environment variable   3. c64-agent-kit shared config
 *   4. PATH               5. the usual install locations for the OS
 *
 * The search rules match c64-agent-kit's c64.py (including its reverse-sorted glob order) so
 * both pick the same tool when nothing is configured. All I/O goes through `FsProbe` so the
 * rules are unit-testable for every OS from any OS.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import { envVarFor, type SharedToolConfig, type ToolKey } from './sharedConfig';

import type { ToolSource } from './types';

export type { ToolSource } from './types';

export interface ToolCandidate {
  readonly key: ToolKey;
  readonly path: string;
  readonly source: ToolSource;
}

export interface FsProbe {
  isFile(path: string): boolean;
  isDir(path: string): boolean;
  /** Entry names of a directory; empty when unreadable. */
  list(dir: string): string[];
}

export const nodeFsProbe: FsProbe = {
  isFile: (p) => {
    try {
      return statSync(p).isFile();
    } catch {
      return false;
    }
  },
  isDir: (p) => {
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  },
  list: (d) => {
    try {
      return existsSync(d) ? readdirSync(d) : [];
    } catch {
      return [];
    }
  },
};

export interface DiscoverContext {
  readonly platform: NodeJS.Platform;
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly fs: FsProbe;
  /** Explicit settings, already resolved for this OS. */
  readonly settings: Partial<Record<ToolKey, string>>;
  readonly shared: SharedToolConfig;
}

export function defaultDiscoverContext(
  settings: Partial<Record<ToolKey, string>>,
  shared: SharedToolConfig,
): DiscoverContext {
  return { platform: process.platform, env: process.env, home: homedir(), fs: nodeFsProbe, settings, shared };
}

function pathApi(platform: NodeJS.Platform): typeof posix {
  return platform === 'win32' ? (win32 as unknown as typeof posix) : posix;
}

function expandHome(pattern: string, ctx: DiscoverContext): string {
  if (pattern === '~') return ctx.home;
  if (pattern.startsWith('~/') || pattern.startsWith('~\\')) {
    return pathApi(ctx.platform).join(ctx.home, pattern.slice(2));
  }
  return pattern;
}

function wildcardToRegExp(segment: string, caseInsensitive: boolean): RegExp {
  const escaped = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, caseInsensitive ? 'i' : '');
}

/**
 * Expands `*` wildcards (within single path segments) against the file system.
 * Results are sorted in reverse order per segment, like c64.py, so `vice-3.10` beats `vice-3.9`.
 */
export function expandPattern(pattern: string, ctx: DiscoverContext): string[] {
  const p = pathApi(ctx.platform);
  const full = expandHome(pattern, ctx);
  const isWin = ctx.platform === 'win32';
  const parts = full.split(isWin ? /[\\/]/ : /\//);
  let roots: string[];
  if (isWin) {
    roots = [`${parts.shift() ?? ''}\\`]; // "C:" → "C:\"
  } else {
    parts.shift(); // leading "" of an absolute path
    roots = ['/'];
  }
  for (const segment of parts) {
    if (segment === '') continue;
    const next: string[] = [];
    for (const root of roots) {
      if (!segment.includes('*')) {
        next.push(p.join(root, segment));
        continue;
      }
      const re = wildcardToRegExp(segment, isWin);
      const matches = ctx.fs
        .list(root)
        .filter((name) => re.test(name))
        .sort()
        .reverse();
      for (const m of matches) next.push(p.join(root, m));
    }
    roots = next;
  }
  return roots;
}

/** Finds an executable on PATH (honours PATHEXT on Windows). */
export function which(name: string, ctx: DiscoverContext): string | undefined {
  const p = pathApi(ctx.platform);
  const isWin = ctx.platform === 'win32';
  const dirs = (ctx.env.PATH ?? ctx.env.Path ?? '').split(isWin ? ';' : ':').filter(Boolean);
  const exts = isWin ? (ctx.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').map((e) => e.toLowerCase()) : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = p.join(dir, isWin && !name.toLowerCase().endsWith(ext) ? name + ext : name);
      if (ctx.fs.isFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/** Install locations searched per tool and OS (step 5). Order matters: first match wins. */
export function searchPatterns(key: ToolKey, platform: NodeJS.Platform): string[] {
  const mac = platform === 'darwin';
  const win = platform === 'win32';
  const viceDirs = mac
    ? [
        '/Applications/vice*/bin',
        '/Applications/VICE*/bin',
        '~/Applications/vice*/bin',
        '/opt/homebrew/bin',
        '/usr/local/bin',
      ]
    : win
      ? [
          'C:\\C64\\GTKVICE*\\bin',
          'C:\\C64\\VICE*\\bin',
          'C:\\Program Files\\GTK3VICE*\\bin',
          'C:\\Program Files\\SDL2VICE*',
          'C:\\Program Files\\VICE*\\bin',
          'C:\\GTK3VICE*\\bin',
          'C:\\SDL2VICE*',
          'C:\\VICE*\\bin',
          'C:\\Tools\\GTK3VICE*\\bin',
          'C:\\Tools\\VICE*\\bin',
          '~\\GTK3VICE*\\bin',
        ]
      : ['/usr/bin', '/usr/local/bin', '/opt/vice*/bin', '~/vice*/bin'];
  const exe = win ? '.exe' : '';
  const sep = win ? '\\' : '/';

  switch (key) {
    case 'kickass_jar':
      return mac || !win
        ? [
            '/Applications/KickAssembler/KickAss.jar',
            '~/Applications/KickAssembler/KickAss.jar',
            '~/KickAssembler/KickAss.jar',
            '~/kickassembler/KickAss.jar',
            '~/Documents/Commodore64/KickAssembler/KickAss.jar',
            '/opt/KickAssembler/KickAss.jar',
            '/opt/kickassembler/KickAss.jar',
            '/usr/local/share/kickassembler/KickAss.jar',
            '/usr/share/kickassembler/KickAss.jar',
          ]
        : [
            'C:\\C64\\KickAssembler\\KickAss.jar',
            'C:\\KickAssembler\\KickAss.jar',
            'C:\\Program Files\\KickAssembler\\KickAss.jar',
            'C:\\Tools\\KickAssembler\\KickAss.jar',
            '~\\KickAssembler\\KickAss.jar',
          ];
    case 'x64sc':
    case 'c1541':
    case 'petcat': {
      const inDirs = viceDirs.map((d) => `${d}${sep}${key}${exe}`);
      // app-bundle-only installs on macOS
      const bundles = mac
        ? [
            `/Applications/vice*/${key}.app/Contents/MacOS/${key}`,
            `/Applications/VICE*/${key}.app/Contents/MacOS/${key}`,
          ]
        : [];
      return [...inDirs, ...bundles];
    }
    case 'exomizer':
      return mac
        ? ['/opt/homebrew/bin/exomizer', '/usr/local/bin/exomizer']
        : win
          ? ['C:\\C64\\exomizer*\\win32\\exomizer.exe']
          : ['/usr/local/bin/exomizer'];
    case 'retrodebugger':
      return mac
        ? [
            '/Applications/RetroDebugger*/Retro Debugger.app/Contents/MacOS/Retro Debugger',
            '/Applications/Retro Debugger.app/Contents/MacOS/Retro Debugger',
            '/Applications/RetroDebugger*/RetroDebugger.app/Contents/MacOS/RetroDebugger',
            '/Applications/RetroDebugger.app/Contents/MacOS/RetroDebugger',
            '~/Applications/RetroDebugger*/Retro Debugger.app/Contents/MacOS/Retro Debugger',
            '/Applications/C64 Debugger.app/Contents/MacOS/C64Debugger',
          ]
        : win
          ? [
              'C:\\C64\\RetroDebugger*\\RetroDebugger.exe',
              'C:\\RetroDebugger*\\RetroDebugger.exe',
              'C:\\Program Files\\RetroDebugger*\\RetroDebugger.exe',
              'C:\\Tools\\RetroDebugger*\\RetroDebugger.exe',
            ]
          : ['~/RetroDebugger*/retrodebugger', '/opt/RetroDebugger*/retrodebugger'];
    case 'regenerator':
      return mac
        ? ['/Applications/regenerator/regenerator2000', '/Applications/regenerator2000']
        : win
          ? ['C:\\regenerator\\regenerator2000.exe', 'C:\\Tools\\regenerator\\regenerator2000.exe']
          : ['/opt/regenerator/regenerator2000'];
    case 'java':
      return mac
        ? ['/Library/Java/JavaVirtualMachines/*/Contents/Home/bin/java', '/opt/homebrew/opt/openjdk/bin/java']
        : win
          ? [
              'C:\\Program Files\\Java\\jdk*\\bin\\java.exe',
              'C:\\Program Files\\Eclipse Adoptium\\*\\bin\\java.exe',
            ]
          : ['/usr/lib/jvm/*/bin/java'];
  }
}

const PATH_NAMES: Partial<Record<ToolKey, string>> = {
  java: 'java',
  x64sc: 'x64sc',
  c1541: 'c1541',
  petcat: 'petcat',
  exomizer: 'exomizer',
  regenerator: 'regenerator2000',
  retrodebugger: 'retrodebugger',
};

/**
 * Turns a user-picked path into the executable to spawn:
 *  - `.../VICE.app` (or anything inside it) → the sibling `bin/<tool>` wrapper, which sets
 *    PROGRAM and VICE_INITIAL_CWD (launching VICE.app directly asks for an emulator and
 *    falls back to ~ as working directory: research/03 §6).
 *  - `Retro Debugger.app` → `Contents/MacOS/Retro Debugger`.
 */
export function normalizeToolPath(key: ToolKey, picked: string, ctx: DiscoverContext): string {
  if (ctx.platform !== 'darwin') return picked;
  const appMatch = /^(.*?\/([^/]+)\.app)(\/.*)?$/.exec(picked);
  if (!appMatch) return picked;
  const [, bundle = '', appName = ''] = appMatch;
  if (key === 'x64sc' || key === 'c1541' || key === 'petcat') {
    const wrapper = posix.join(posix.dirname(bundle), 'bin', key);
    if (ctx.fs.isFile(wrapper)) return wrapper;
  }
  const inner = posix.join(bundle, 'Contents', 'MacOS', appName);
  if (ctx.fs.isFile(inner)) return inner;
  const macosDir = posix.join(bundle, 'Contents', 'MacOS');
  const first = ctx.fs.list(macosDir)[0];
  return first ? posix.join(macosDir, first) : picked;
}

/** Every candidate for `key`, best first, de-duplicated. Only existing files are returned. */
export function findCandidates(key: ToolKey, ctx: DiscoverContext): ToolCandidate[] {
  const out: ToolCandidate[] = [];
  const seen = new Set<string>();
  const add = (path: string | undefined, source: ToolSource): void => {
    if (!path) return;
    const normalized = normalizeToolPath(key, path, ctx);
    if (seen.has(normalized) || !ctx.fs.isFile(normalized)) return;
    seen.add(normalized);
    out.push({ key, path: normalized, source });
  };

  add(ctx.settings[key], 'setting');
  add(ctx.env[envVarFor(key)], 'env');
  const shared = ctx.shared[key];
  add(typeof shared === 'string' ? shared : undefined, 'shared-config');
  if (key === 'java' && ctx.env.JAVA_HOME) {
    add(
      pathApi(ctx.platform).join(ctx.env.JAVA_HOME, 'bin', ctx.platform === 'win32' ? 'java.exe' : 'java'),
      'env',
    );
  }
  const pathName = PATH_NAMES[key];
  if (pathName) add(which(pathName, ctx), 'path');
  for (const pattern of searchPatterns(key, ctx.platform)) {
    for (const hit of expandPattern(pattern, ctx)) add(hit, 'search');
  }
  return out;
}

export const ALL_TOOLS: readonly ToolKey[] = [
  'java',
  'kickass_jar',
  'x64sc',
  'c1541',
  'petcat',
  'exomizer',
  'retrodebugger',
  'regenerator',
];

/** The chosen candidate (first) and the alternatives for every tool. */
export function discoverAll(ctx: DiscoverContext): Record<ToolKey, ToolCandidate[]> {
  const result = {} as Record<ToolKey, ToolCandidate[]>;
  for (const key of ALL_TOOLS) result[key] = findCandidates(key, ctx);
  return result;
}
