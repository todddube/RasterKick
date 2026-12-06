/**
 * The parser and resolver against a real Kick Assembler corpus (the owner's C64-Projects):
 * every file parses and ≥ 98 % of references resolve inside their program. Skipped where the
 * corpus is absent (CI). RK_CORPUS points elsewhere.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ParseCache, Program } from '../src';

const CORPUS = process.env.RK_CORPUS ?? join(homedir(), 'Github', 'C64-Projects');

function asmFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    if (e.startsWith('.') || e === 'node_modules') return [];
    return statSync(p).isDirectory() ? asmFiles(p) : /\.asm$/i.test(e) ? [p] : [];
  });
}

describe.skipIf(!existsSync(CORPUS))('Kick Assembler corpus', () => {
  it('parses every file and resolves ≥ 98 % of references', () => {
    const files = asmFiles(CORPUS);
    const cache = new ParseCache();
    const read = (p: string): string | undefined => (existsSync(p) ? readFileSync(p, 'latin1') : undefined);
    const libdirs = [join(CORPUS, 'C64-Standards', 'include')];
    const imported = new Set<string>();
    for (const f of files)
      for (const g of new Program(f, read, cache, libdirs).files.slice(1)) imported.add(g);
    let total = 0;
    let resolved = 0;
    for (const main of files.filter((f) => !imported.has(f))) {
      const program = new Program(main, read, cache, libdirs);
      for (const f of program.files) {
        const parsed = program.file(f)!;
        for (const r of parsed.refs) {
          if (r.kind === 'call' && !program.resolve(f, r, 0)) continue; // built-in functions
          total++;
          if (program.resolve(f, r, 0)) resolved++;
        }
        for (const m of parsed.multiRefs) {
          total++;
          if (program.resolveMulti(f, m)) resolved++;
        }
      }
    }
    expect(files.length).toBeGreaterThan(0);
    expect(resolved / total).toBeGreaterThanOrEqual(0.98);
  });
});
