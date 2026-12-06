import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  defaultDiscoverContext,
  expandPostBuildArgs,
  findCandidates,
  POST_BUILD_PRESETS,
  runPostBuild,
  which,
} from '../src';

const vars = { prg: join('/p', 'bin', 'main.prg'), projectDir: '/p', video: 'ntsc' as const };

describe('post-build steps', () => {
  it('expands variables', () => {
    expect(
      expandPostBuildArgs(['-o', '${outDir}/${name}-packed.prg', '${prg}', '${video}', '${nope}'], vars),
    ).toEqual([
      '-o',
      `${join('/p', 'bin')}/main-packed.prg`,
      join('/p', 'bin', 'main.prg'),
      'ntsc',
      '${nope}',
    ]);
  });

  it('runs steps in order without a shell and stops at the first failure', async () => {
    const node = process.execPath;
    const dir = mkdtempSync(join(tmpdir(), 'rk-pb-'));
    const out: string[] = [];
    const results = await runPostBuild(
      [
        { name: 'one', run: node, args: ['-e', 'console.log("hi; rm -rf /")'] },
        { run: node, args: ['-e', 'process.exit(3)'] },
        { run: node, args: ['-e', 'console.log("never")'] },
      ],
      { ...vars, projectDir: dir },
      () => undefined,
      (t) => out.push(t),
    );
    expect(results.map((r) => r.code)).toEqual([0, 3]);
    expect(results[0]?.output.trim()).toBe('hi; rm -rf /'); // an argument, not a shell command
    expect(out.join('')).not.toContain('never');
  });

  it('reports a missing program instead of throwing', async () => {
    const [r] = await runPostBuild([{ run: 'no-such-tool-rk' }], vars, () => undefined);
    expect(r?.code).toBeNull();
    expect(r?.output).toMatch(/ENOENT/);
  });
});

const ctx = defaultDiscoverContext({}, {});
const EXO = findCandidates('exomizer', ctx)[0]?.path ?? which('exomizer', ctx);
const C1541 = findCandidates('c1541', ctx)[0]?.path;
const PRG = Buffer.from([
  0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c,
  0x0d, 0x08,
]);

describe('presets with the real tools', () => {
  const setup = (): { dir: string; prg: string } => {
    const dir = mkdtempSync(join(tmpdir(), 'rk-pb-real-'));
    const prg = join(dir, 'demo.prg');
    writeFileSync(prg, PRG);
    return { dir, prg };
  };
  const tool = (name: string): string | undefined =>
    name === 'exomizer' ? EXO : name === 'c1541' ? C1541 : undefined;

  it.skipIf(!EXO)('packs with exomizer', async () => {
    const { dir, prg } = setup();
    const [r] = await runPostBuild(
      [POST_BUILD_PRESETS[0]!.step],
      { prg, projectDir: dir, video: 'ntsc' },
      tool,
    );
    expect(r?.code, r?.output).toBe(0);
    expect(existsSync(join(dir, 'demo-packed.prg'))).toBe(true);
    expect(readFileSync(join(dir, 'demo-packed.prg'))[0]).toBe(0x01); // loads at $0801
  });

  it.skipIf(!C1541)('makes a .d64 with c1541', async () => {
    const { dir, prg } = setup();
    const [r] = await runPostBuild(
      [POST_BUILD_PRESETS[1]!.step],
      { prg, projectDir: dir, video: 'ntsc' },
      tool,
    );
    expect(r?.code, r?.output).toBe(0);
    expect(readFileSync(join(dir, 'demo.d64')).length).toBe(174848);
  });
});
