import { posix, win32 } from 'node:path';
import type { FsProbe } from '../src';

/** In-memory FsProbe: give it file paths; directories are derived. */
export function fakeFs(files: readonly string[], platform: NodeJS.Platform = 'darwin'): FsProbe {
  const p = platform === 'win32' ? win32 : posix;
  const norm = (x: string): string => (platform === 'win32' ? x.toLowerCase() : x);
  const fileSet = new Set(files.map(norm));
  const children = new Map<string, Set<string>>();
  for (const f of files) {
    let cur = f;
    for (;;) {
      const parent = p.dirname(cur);
      if (parent === cur) break;
      const key = norm(parent);
      const set = children.get(key) ?? new Set<string>();
      set.add(p.basename(cur));
      children.set(key, set);
      cur = parent;
    }
  }
  return {
    isFile: (x) => fileSet.has(norm(x)),
    isDir: (x) => children.has(norm(x)),
    list: (d) => [...(children.get(norm(d)) ?? [])],
  };
}
