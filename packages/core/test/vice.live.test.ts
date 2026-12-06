/**
 * Spike S1 (spec/03-roadmap.md): checkpoint → stopped → step → step over → step out against a
 * real VICE, driven from Node through ViceSession. Opens an emulator window, so it is opt-in:
 *
 *   RK_RUN_EMULATORS=1 npx vitest run packages/core/test/vice.live.test.ts
 */
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CpOp,
  defaultDiscoverContext,
  findCandidates,
  freePort,
  launch,
  parseDebugDump,
  runBuild,
  SourceMap,
  viceArgs,
  ViceSession,
  type LaunchedProcess,
} from '../src';

const ctx = defaultDiscoverContext({}, {});
const X64SC = findCandidates('x64sc', ctx)[0]?.path;
const JAR = findCandidates('kickass_jar', ctx)[0]?.path;
const JAVA = findCandidates('java', ctx)[0]?.path;
const enabled = process.env.RK_RUN_EMULATORS === '1' && !!X64SC && !!JAR && !!JAVA;

describe.skipIf(!enabled)('ViceSession against a real VICE (spike S1)', () => {
  let vice: LaunchedProcess | undefined;
  let session: ViceSession;
  let map: SourceMap;
  const addr = (name: string): number => {
    const l = map.label(name);
    if (!l) throw new Error(`no label ${name}`);
    return l.address;
  };

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rk-vice-'));
    copyFileSync(
      fileURLToPath(new URL('./fixtures/debug/stepper.asm', import.meta.url)),
      join(dir, 'main.asm'),
    );
    const build = await runBuild({
      java: JAVA!,
      kickassJar: JAR!,
      projectDir: dir,
      main: 'main.asm',
      outDir: 'bin',
      debugArtifacts: true,
    });
    expect(build.ok, build.stdout).toBe(true);
    map = new SourceMap(parseDebugDump(readFileSync(build.dbg!, 'utf8')));

    const port = await freePort();
    vice = launch(
      X64SC!,
      viceArgs({
        x64sc: X64SC!,
        prg: build.prg!,
        video: 'ntsc',
        autostartMode: 'inject',
        warpOnLoad: true,
        jamAction: 1,
        binaryMonitorPort: port,
        extraArgs: ['+sound'],
      }),
    );
    session = await ViceSession.connect({
      port,
      timeoutMs: 20_000,
      trace: process.env.RK_VICE_TRACE ? (l) => console.error(l) : undefined,
    });
  }, 40_000);

  afterAll(async () => {
    await session?.quit();
    vice?.kill();
  });

  it('reads VICE info, the register layout and the banks', async () => {
    const info = await session.info();
    expect(info.version).toMatch(/^3\.\d+/);
    expect(session.registerLayout.map((r) => r.name)).toEqual(
      expect.arrayContaining(['PC', 'A', 'X', 'Y', 'SP']),
    );
    expect(session.bankNames).toEqual(expect.arrayContaining(['cpu', 'ram', 'io']));
    expect(session.isRunning).toBe(true);
  });

  it('stops at an exec checkpoint', async () => {
    const cp = await session.setCheckpoint({ start: addr('outer'), op: CpOp.exec });
    const stop = await session.waitForStop(20_000); // autostart of the program takes a moment
    expect(stop).toMatchObject({ reason: 'breakpoint', pc: addr('outer') });
    expect(stop.checkpoint?.id).toBe(cp.id);
    expect(session.isRunning).toBe(false);
    expect(session.registersAtStop?.PC).toBe(addr('outer'));
    await session.deleteCheckpoint(cp.id);
    expect(await session.listCheckpoints()).toEqual([]);
  }, 30_000);

  it('steps into, over a JSR, and out of a subroutine', async () => {
    const lda = addr('outer');
    let stop = await session.stepInstruction(); // lda #1
    expect(stop).toMatchObject({ reason: 'step', pc: lda + 2 });
    stop = await session.stepOver(); // jsr inner, run as one step
    expect(stop.pc).toBe(lda + 5);
    expect((await session.readRegisters()).A).toBe(3);
    await session.stepInstruction(); // sta $0400
    expect((await session.readMemory(0x0400, 1))[0]).toBe(3);
    stop = await session.stepOut(); // back into loop, after "jsr outer"
    expect(stop.reason).toBe('step');
    expect(stop.pc).toBe(addr('loop') + 3);
  });

  it('steps into a JSR', async () => {
    const cp = await session.setCheckpoint({ start: addr('outer') + 2, op: CpOp.exec, temporary: true });
    await session.resume();
    expect((await session.waitForStop()).pc).toBe(addr('outer') + 2);
    expect((await session.stepInstruction()).pc).toBe(addr('inner'));
    await session.deleteCheckpoint(cp.id).catch(() => undefined); // temporary: may be gone already
  });

  it('reads memory while running without reporting a stop', async () => {
    let reported = 0;
    const onStop = (): void => {
      reported++;
    };
    session.on('stopped', onStop);
    await session.resume();
    const bytes = await session.readMemory(addr('inner'), 3);
    expect([...bytes]).toEqual([0x18, 0x69, 0x02]); // clc; adc #2
    expect(session.isRunning).toBe(true);
    expect(reported).toBe(0);
    session.off('stopped', onStop);
  });

  it('pauses a running machine', async () => {
    const stop = await session.pause();
    expect(stop.reason).toBe('pause');
    expect(session.isRunning).toBe(false);
  });

  it('honours a condition on a checkpoint', async () => {
    // X counts up in the loop: stop only when it reaches 5 on the next pass through "inx".
    const inx = addr('loop') + 3;
    const x0 = (await session.readRegisters()).X ?? 0;
    const want = (x0 + 5) & 0xff;
    const cp = await session.setCheckpoint({ start: inx, op: CpOp.exec }, `X == $${want.toString(16)}`);
    await session.resume();
    const stop = await session.waitForStop();
    expect(stop).toMatchObject({ reason: 'breakpoint', pc: inx });
    expect((await session.readRegisters()).X).toBe(want);
    await session.deleteCheckpoint(cp.id);
  });
});

// Reported only when the live tests are skipped, so `vitest` output says why.
describe.skipIf(enabled)('ViceSession live tests', () => {
  it.skip(`skipped: set RK_RUN_EMULATORS=1 (VICE ${X64SC ? 'found' : 'not found'})`, () => undefined);
});
