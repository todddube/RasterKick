/**
 * RetroDebuggerSession against a real RetroDebugger (spike S2 → backend). Opt-in:
 *   RK_RUN_EMULATORS=1 npx vitest run packages/core/test/retrodebugger.live.test.ts
 *
 * Runs RetroDebugger headless (--mcp-headless starts its WebSocket server without touching its
 * settings). RetroDebugger keeps its state in ~/Library/RetroDebugger and ignores $HOME, so the
 * test copies that folder first and puts it back afterwards.
 */
import { cpSync, existsSync, mkdtempSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CpOp,
  defaultDiscoverContext,
  findCandidates,
  launch,
  parseDebugDump,
  RetroDebuggerSession,
  runBuild,
  SourceMap,
  type LaunchedProcess,
} from '../src';

const ctx = defaultDiscoverContext({}, {});
const RD = findCandidates('retrodebugger', ctx)[0]?.path;
const JAR = findCandidates('kickass_jar', ctx)[0]?.path;
const JAVA = findCandidates('java', ctx)[0]?.path;
const STATE = join(homedir(), 'Library', 'RetroDebugger');
const enabled =
  process.env.RK_RUN_EMULATORS === '1' && !!RD && !!JAR && !!JAVA && process.platform === 'darwin';

describe.skipIf(!enabled)('RetroDebuggerSession against a real RetroDebugger', () => {
  let rd: LaunchedProcess | undefined;
  let s: RetroDebuggerSession;
  let map: SourceMap;
  let prg: string;
  let backup: string | undefined;
  const addr = (n: string): number => map.label(n)!.address;

  beforeAll(async () => {
    if (existsSync(STATE)) {
      backup = mkdtempSync(join(tmpdir(), 'rk-rd-state-'));
      cpSync(STATE, backup, { recursive: true });
    }
    const dir = mkdtempSync(join(tmpdir(), 'rk-rd-'));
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
    expect(build.ok).toBe(true);
    prg = build.prg!;
    map = new SourceMap(parseDebugDump(readFileSync(build.dbg!, 'utf8')));
    rd = launch(RD!, ['--mcp-headless', '-c64']);
    s = await RetroDebuggerSession.connect({ timeoutMs: 20_000 });
  }, 60_000);

  afterAll(async () => {
    await s?.quit();
    rd?.kill();
    // RetroDebugger writes its state while quitting: restore only after it has exited.
    await Promise.race([rd?.exited, new Promise((r) => setTimeout(r, 10_000))]);
    if (backup) {
      rmSync(STATE, { recursive: true, force: true });
      cpSync(backup, STATE, { recursive: true });
    }
  });

  it('stops at a breakpoint after loading the program', async () => {
    await s.setCheckpoint({ start: addr('outer'), op: CpOp.exec });
    await s.autostart(prg);
    const stop = await s.waitForStop(20_000);
    expect(stop).toMatchObject({ reason: 'breakpoint', pc: addr('outer') });
    expect((await s.readRegisters()).PC).toBe(addr('outer'));
  }, 30_000);

  it('steps, steps over a JSR and steps out (emulated)', async () => {
    expect((await s.stepInstruction()).pc).toBe(addr('outer') + 2);
    expect((await s.stepOver()).pc).toBe(addr('outer') + 5);
    expect((await s.readRegisters()).A).toBe(3);
    const out = await s.stepOut();
    expect(out).toMatchObject({ reason: 'step', pc: addr('loop') + 3 });
  });

  it('stops at a raster line (native) and on a store', async () => {
    await s.deleteCheckpoint(1); // the breakpoint at outer
    const raster = await s.setRasterBreakpoint(0x32);
    await s.resume();
    const r = await s.waitForStop(5_000);
    expect(r).toMatchObject({ reason: 'breakpoint', checkpoint: { id: raster.id } });
    expect((await s.readRegisters()).LIN).toBe(0x32);
    await s.deleteCheckpoint(raster.id);
    const watch = await s.setCheckpoint({ start: 0x0400, op: CpOp.store });
    await s.resume();
    const w = await s.waitForStop(5_000);
    expect(w.checkpoint).toMatchObject({ id: watch.id, op: CpOp.store });
    await s.deleteCheckpoint(watch.id);
  });

  it('reads and writes memory and grabs the screen as PNG', async () => {
    await s.writeMemory(0xc000, Uint8Array.from([1, 2, 3]));
    expect([...(await s.readMemory(0xc000, 3))]).toEqual([1, 2, 3]);
    expect((await s.readMemory(0, 0x10000)).length).toBe(0x10000);
    const shot = await s.display();
    expect(shot.png.subarray(1, 4).toString()).toBe('PNG');
    expect(shot.width).toBeGreaterThan(300);
  });

  it('refuses conditions and register writes other than PC', async () => {
    await expect(s.setCheckpoint({ start: 0x1000, op: CpOp.exec }, 'A == 1')).rejects.toThrow(/conditions/);
    await expect(s.writeRegister('A', 1)).rejects.toThrow(/only change PC/);
  });

  it('pauses a running program', async () => {
    await s.resume();
    await new Promise((r) => setTimeout(r, 200));
    expect((await s.pause()).reason).toBe('pause');
    expect(s.isRunning).toBe(false);
  });
});
