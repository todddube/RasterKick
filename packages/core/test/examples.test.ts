/**
 * The example projects in /examples stay healthy: they assemble with the real Kick Assembler
 * (when installed) and every reference resolves, apart from Kick Assembler's built-ins.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { defaultDiscoverContext, findCandidates, ParseCache, Program, runBuild } from '../src';

const EXAMPLES = fileURLToPath(new URL('../../../examples/', import.meta.url));
const projects = readdirSync(EXAMPLES).filter((d) => existsSync(join(EXAMPLES, d, 'main.asm')));
const BUILTINS = new Set([
  'BasicUpstart2',
  'BLACK',
  'WHITE',
  'RED',
  'CYAN',
  'PURPLE',
  'GREEN',
  'BLUE',
  'YELLOW',
  'ORANGE',
  'BROWN',
  'LIGHT_RED',
  'DARK_GREY',
  'GREY',
  'LIGHT_GREEN',
  'LIGHT_BLUE',
  'LIGHT_GREY',
  'round',
  'sin',
  'toRadians',
  'abs',
  'pow',
]);

const ctx = defaultDiscoverContext({}, {});
const JAVA = findCandidates('java', ctx)[0]?.path;
const JAR = findCandidates('kickass_jar', ctx)[0]?.path;

describe('examples', () => {
  it('has the showcase projects', () => {
    expect(projects.sort()).toEqual(['jam-demo', 'raster-demo']);
  });

  it.each(projects)('%s: every reference resolves (except Kick Assembler built-ins)', (name) => {
    const program = new Program(
      join(EXAMPLES, name, 'main.asm'),
      (p) => (existsSync(p) ? readFileSync(p, 'utf8') : undefined),
      new ParseCache(),
    );
    const unresolved: string[] = [];
    for (const f of program.files) {
      const parsed = program.file(f)!;
      for (const r of parsed.refs)
        if (!program.resolve(f, r, 0) && !BUILTINS.has(r.path[0]!)) unresolved.push(r.path.join('.'));
      for (const m of parsed.multiRefs)
        if (!program.resolveMulti(f, m)) unresolved.push(`!${m.name}${m.direction}`);
    }
    expect(unresolved).toEqual([]);
    expect(program.missingImports).toEqual([]);
  });

  it.skipIf(!JAVA || !JAR).each(projects)(
    '%s: assembles with Kick Assembler',
    async (name) => {
      const result = await runBuild({
        java: JAVA!,
        kickassJar: JAR!,
        projectDir: join(EXAMPLES, name),
        main: 'main.asm',
        outDir: mkdtempSync(join(tmpdir(), 'rk-example-')),
        debugArtifacts: true,
      });
      expect(result.problems, result.stdout).toEqual([]);
      expect(result.ok).toBe(true);
    },
    60_000,
  );
});
