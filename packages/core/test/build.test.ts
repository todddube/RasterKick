import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildCommand,
  interpretBuildOutput,
  parseAsmInfo,
  extractAsmInfoBlock,
  runBuild,
  type BuildRequest,
} from '../src';

// These tests use POSIX-style fixture paths; Windows path handling is covered in toolchain.test.ts.
const describePosix = process.platform === 'win32' ? describe.skip : describe;

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/kickass-5.25/${name}`, import.meta.url)), 'utf8');

const req = (main: string, debugArtifacts = true): BuildRequest => ({
  java: 'java',
  kickassJar: '/kick/KickAss.jar',
  projectDir: '/path/to/project',
  main,
  outDir: 'bin',
  debugArtifacts,
});

describePosix('buildCommand', () => {
  it('builds an absolute, shell-free KickAss command line', () => {
    const cmd = buildCommand({
      ...req('main.asm'),
      classpath: ['/kick/plugin.jar'],
      libdirs: ['../C64-Standards/include'],
      defines: ['DEBUG'],
      extraArgs: ['-warningsoff'],
    });
    expect(cmd[0]).toBe('java');
    expect(cmd).toContain('kickass.KickAssembler');
    expect(cmd[2]).toMatch(/KickAss\.jar[:;]\/kick\/plugin\.jar/);
    expect(cmd).toContain('/path/to/project/main.asm');
    expect(cmd.slice(cmd.indexOf('-odir'), cmd.indexOf('-odir') + 2)).toEqual([
      '-odir',
      '/path/to/project/bin',
    ]);
    expect(cmd).toEqual(expect.arrayContaining(['-debugdump', '-vicesymbols', '-define', 'DEBUG']));
    expect(cmd.slice(cmd.indexOf('-libdir'), cmd.indexOf('-libdir') + 2)).toEqual([
      '-libdir',
      '/path/to/C64-Standards/include',
    ]);
    expect(cmd.at(-1)).toBe('-warningsoff');
  });

  it('leaves debug artifacts out of release builds', () => {
    expect(buildCommand(req('main.asm', false))).not.toContain('-debugdump');
  });
});

describe('asminfo', () => {
  it('parses errors in imported files with exact ranges', () => {
    const info = parseAsmInfo(extractAsmInfoBlock(fixture('build-err.stdout.txt')) ?? '');
    expect(info.problems).toEqual([
      {
        severity: 'error',
        file: '/path/to/project/inc/lib.asm',
        line1: 3,
        col1: 7,
        line2: 3,
        col2: 17,
        message: "Unknown symbol 'bar_missing'",
      },
      {
        severity: 'error',
        file: '/path/to/project/err.asm',
        line1: 4,
        col1: 7,
        line2: 4,
        col2: 19,
        message: "Unknown symbol 'undefined_sym'",
      },
    ]);
  });

  it('keeps semicolons inside messages and maps warnings', () => {
    const info = parseAsmInfo('[errors]\nWarning;1,1,1,5,0;a;b\n[files]\n0;/x;y.asm');
    expect(info.problems[0]).toMatchObject({ severity: 'warning', message: 'a;b', file: '/x;y.asm' });
  });
});

describePosix('interpretBuildOutput (golden KickAss 5.25 output)', () => {
  const exists = (p: string): boolean => p.startsWith('/path/to/project/bin/a.');

  it('success: artifacts, memory map, no problems', () => {
    const r = interpretBuildOutput(req('a.asm'), fixture('build-a.stdout.txt'), '', 0, exists);
    expect(r.ok).toBe(true);
    expect(r.problems).toEqual([]);
    expect(r.prg).toBe('/path/to/project/bin/a.prg');
    expect(r.dbg).toBe('/path/to/project/bin/a.dbg');
    expect(r.vs).toBe('/path/to/project/bin/a.vs');
    expect(r.memoryMap).toEqual([
      { segment: 'Default', start: 0x0801, end: 0x080c, name: 'Basic' },
      { segment: 'Default', start: 0x080e, end: 0x081e, name: 'Basic End' },
      { segment: 'Drive', start: 0x0500, end: 0x0500, name: 'Drive' },
    ]);
  });

  it('keeps .print output as messages', () => {
    const r = interpretBuildOutput(req('warn.asm'), fixture('build-warn.stdout.txt'), '', 0, () => true);
    expect(r.messages).toContain('hello from print');
  });

  it('failure: structured problems, no artifacts', () => {
    const r = interpretBuildOutput(req('err.asm'), fixture('build-err.stdout.txt'), '', 1, () => true);
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(2);
    expect(r.prg).toBeUndefined();
  });

  it('syntax error', () => {
    const r = interpretBuildOutput(req('syn.asm'), fixture('build-syn.stdout.txt'), '', 1);
    expect(r.problems[0]).toMatchObject({ message: 'Syntax error', line1: 2, col1: 16 });
  });

  it('a crash without asminfo still yields one problem on the main file', () => {
    const r = interpretBuildOutput(
      req('main.asm'),
      '',
      'Error: Unable to access jarfile /kick/KickAss.jar',
      1,
    );
    expect(r.problems).toEqual([
      expect.objectContaining({
        file: '/path/to/project/main.asm',
        message: expect.stringContaining('jarfile'),
      }),
    ]);
  });
});

// Runs the real assembler when it is installed (the owner's Mac); skipped in CI.
const JAR = process.env.C64_KICKASS_JAR ?? '/Applications/KickAssembler/KickAss.jar';
const javaOk = ((): boolean => {
  try {
    execFileSync('java', ['-version'], { stdio: 'ignore' });
    return existsSync(JAR);
  } catch {
    return false;
  }
})();

describe.skipIf(!javaOk)('runBuild with the real Kick Assembler', () => {
  it('builds, reports errors and never empties bin/', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rk-build-'));
    writeFileSync(join(dir, 'main.asm'), fixture('main.asm'));
    const base: BuildRequest = {
      java: 'java',
      kickassJar: JAR,
      projectDir: dir,
      main: 'main.asm',
      outDir: 'bin',
      debugArtifacts: true,
    };

    const ok = await runBuild(base);
    expect(ok.ok).toBe(true);
    expect(ok.prg && existsSync(ok.prg)).toBe(true);
    expect(ok.dbg && existsSync(ok.dbg)).toBe(true);

    writeFileSync(join(dir, 'bin', 'keep.me'), 'user file');
    writeFileSync(join(dir, 'main.asm'), `${fixture('main.asm')}\n  jmp nowhere\n`);
    const bad = await runBuild(base);
    expect(bad.ok).toBe(false);
    expect(bad.problems[0]?.message).toContain("Unknown symbol 'nowhere'");
    expect(existsSync(join(dir, 'bin', 'keep.me'))).toBe(true);
  }, 60_000);
});
