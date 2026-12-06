/**
 * VICE binary monitor codec + ViceSession against a fake VICE that reproduces the event
 * ordering recorded live on VICE 3.10 (see vice.live.test.ts and research/03 §1).
 */
import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  advanceBody,
  checkpointSetBody,
  Cmd,
  CpOp,
  encodeRequest,
  FrameDecoder,
  memoryGetBody,
  parseBanksAvailable,
  parseCheckpoint,
  parseMemory,
  parseRegisters,
  parseRegistersAvailable,
  parseViceInfo,
  registersSetBody,
  ViceMonitorError,
  ViceSession,
} from '../src';

function frame(type: number, requestId: number, body: Buffer = Buffer.alloc(0), error = 0): Buffer {
  const head = Buffer.alloc(12);
  head.writeUInt8(2, 0);
  head.writeUInt8(2, 1);
  head.writeUInt32LE(body.length, 2);
  head.writeUInt8(type, 6);
  head.writeUInt8(error, 7);
  head.writeUInt32LE(requestId >>> 0, 8);
  return Buffer.concat([head, body]);
}

const EVENT = 0xffffffff;
const pcBody = (pc: number): Buffer => Buffer.from([pc & 0xff, pc >> 8]);

describe('protocol codec', () => {
  it('encodes requests as STX, API 2, length, id, command, body', () => {
    expect(encodeRequest(7, Cmd.memoryGet, memoryGetBody(0xd020, 0xd021)).toString('hex')).toBe(
      '0202' + '08000000' + '07000000' + '01' + '00' + '20d0' + '21d0' + '00' + '0000',
    );
  });

  it('builds checkpoint, step and register bodies', () => {
    expect(checkpointSetBody({ start: 0x0816, op: CpOp.exec }).toString('hex')).toBe(
      '1608160801010400' + '00',
    );
    expect(advanceBody(true, 1).toString('hex')).toBe('010100');
    expect(registersSetBody(0, [{ id: 3, value: 0x0810 }]).toString('hex')).toBe('000100' + '03031008');
  });

  it('splits a byte stream into frames, across chunk boundaries', () => {
    const d = new FrameDecoder();
    const bytes = Buffer.concat([frame(0x81, 1), frame(0x62, EVENT, pcBody(0x0810))]);
    expect(d.push(bytes.subarray(0, 5))).toEqual([]);
    const frames = d.push(bytes.subarray(5));
    expect(frames.map((f) => [f.type, f.requestId])).toEqual([
      [0x81, 1],
      [0x62, EVENT],
    ]);
    expect(frames[1]?.body.readUInt16LE(0)).toBe(0x0810);
  });

  it('reads a full 64 KiB memory reply (its u16 length says 0)', () => {
    const body = Buffer.concat([Buffer.from([0, 0]), Buffer.alloc(0x10000, 0xea)]);
    expect(parseMemory(body)).toHaveLength(0x10000);
    expect([...parseMemory(Buffer.from('0300186902', 'hex'))]).toEqual([0x18, 0x69, 0x02]);
  });

  it('parses responses from real VICE 3.10 bytes', () => {
    // Captured with RK_VICE_TRACE=1 against VICE 3.10 (x64sc, NTSC).
    const regs = parseRegisters(Buffer.from('0a00030381fd0300ff000301ff000302fa000304fd000337', 'hex'));
    expect(regs.get(3)).toBe(0xfd81); // PC
    expect(regs.get(0)).toBe(0xff); // A
    const layout = parseRegistersAvailable(Buffer.from('0200' + '05031002' + '5043' + '0400080141', 'hex'));
    expect(layout).toEqual([
      { id: 3, bits: 16, name: 'PC' },
      { id: 0, bits: 8, name: 'A' },
    ]);
    const banks = parseBanksAvailable(
      Buffer.from('0200' + '0a0000' + '0764656661756c74' + '060100' + '03637075', 'hex'),
    );
    expect(banks.map((b) => b.name)).toEqual(['default', 'cpu']);
    const cp = parseCheckpoint(Buffer.from('01000000011a081a080101040101000000000000000000', 'hex'));
    expect(cp).toMatchObject({
      id: 1,
      hit: true,
      start: 0x081a,
      end: 0x081a,
      op: CpOp.exec,
      temporary: true,
    });
    expect(parseViceInfo(Buffer.from('04030a0000' + '04' + '00000000', 'hex')).version).toBe('3.10.0.0');
  });
});

// ── fake VICE ─────────────────────────────────────────────────────────────────────────────

class FakeVice {
  readonly server: Server;
  socket: Socket | undefined;
  running = true;
  pc = 0xfd81;
  a = 0;
  readonly memory = Buffer.alloc(0x10000);
  readonly checkpoints = new Map<number, { start: number; temporary: boolean }>();
  private nextCp = 1;
  readonly commands: number[] = [];

  constructor() {
    this.server = createServer((s) => {
      this.socket = s;
      const d = new FakeDecoder();
      s.on('data', (chunk: Buffer) => {
        for (const r of d.push(chunk)) this.handle(r.id, r.cmd, r.body);
      });
    });
  }

  async listen(): Promise<number> {
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', ok));
    const a = this.server.address();
    return typeof a === 'object' && a ? a.port : 0;
  }

  private send(b: Buffer): void {
    this.socket?.write(b);
  }

  private regs(): Buffer {
    const b = Buffer.alloc(2 + 2 * 4);
    b.writeUInt16LE(2, 0);
    b.writeUInt8(3, 2);
    b.writeUInt8(3, 3);
    b.writeUInt16LE(this.pc, 4);
    b.writeUInt8(3, 6);
    b.writeUInt8(0, 7);
    b.writeUInt16LE(this.a, 8);
    return b;
  }

  private stop(): void {
    this.running = false;
    this.send(frame(Cmd.registersGet, EVENT, this.regs()));
    this.send(frame(Cmd.stopped, EVENT, pcBody(this.pc)));
  }

  private cpInfo(id: number, hit: boolean): Buffer {
    const cp = this.checkpoints.get(id)!;
    const b = Buffer.alloc(23);
    b.writeUInt32LE(id, 0);
    b.writeUInt8(hit ? 1 : 0, 4);
    b.writeUInt16LE(cp.start, 5);
    b.writeUInt16LE(cp.start, 7);
    b.writeUInt8(1, 9);
    b.writeUInt8(1, 10);
    b.writeUInt8(CpOp.exec, 11);
    b.writeUInt8(cp.temporary ? 1 : 0, 12);
    return b;
  }

  /** The machine enters the monitor by itself at `pc` (no checkpoint), as VICE does on a JAM. */
  stopAt(pc: number): void {
    this.pc = pc;
    this.stop();
  }

  /** The emulated program reaches `pc` while running. */
  hit(pc: number): void {
    const id = [...this.checkpoints].find(([, c]) => c.start === pc)?.[0];
    this.pc = pc;
    if (!this.running || id === undefined) return;
    this.send(frame(Cmd.checkpointGet, EVENT, this.cpInfo(id, true)));
    this.stop();
  }

  private handle(id: number, cmd: number, body: Buffer): void {
    this.commands.push(cmd);
    // Any command while running enters the monitor first.
    if (this.running && cmd !== Cmd.exit) this.stop();
    switch (cmd) {
      case Cmd.ping:
        return this.send(frame(cmd, id));
      case Cmd.registersAvailable:
        return this.send(frame(cmd, id, Buffer.from('0200' + '05031002' + '5043' + '0400080141', 'hex')));
      case Cmd.banksAvailable:
        return this.send(
          frame(cmd, id, Buffer.from('0200' + '0a0000' + '0764656661756c74' + '060100' + '03637075', 'hex')),
        );
      case Cmd.registersGet:
        return this.send(frame(cmd, id, this.regs()));
      case Cmd.memoryGet: {
        const start = body.readUInt16LE(1);
        const end = body.readUInt16LE(3);
        const data = this.memory.subarray(start, end + 1);
        const len = Buffer.alloc(2);
        len.writeUInt16LE(data.length);
        return this.send(frame(cmd, id, Buffer.concat([len, data])));
      }
      case Cmd.checkpointSet: {
        const cid = this.nextCp++;
        this.checkpoints.set(cid, { start: body.readUInt16LE(0), temporary: body.readUInt8(7) === 1 });
        return this.send(frame(Cmd.checkpointGet, id, this.cpInfo(cid, false)));
      }
      case Cmd.checkpointDelete: {
        const cid = body.readUInt32LE(0);
        if (!this.checkpoints.delete(cid)) return this.send(frame(cmd, id, Buffer.alloc(0), 0x01));
        return this.send(frame(cmd, id));
      }
      case Cmd.checkpointList: {
        for (const cid of this.checkpoints.keys())
          this.send(frame(Cmd.checkpointGet, id, this.cpInfo(cid, false)));
        const n = Buffer.alloc(4);
        n.writeUInt32LE(this.checkpoints.size);
        return this.send(frame(cmd, id, n));
      }
      case Cmd.exit:
        this.send(frame(cmd, id));
        // The resumed event comes just after the ack (VICE 3.10).
        setTimeout(() => {
          this.running = true;
          this.send(frame(Cmd.resumed, EVENT, pcBody(this.pc)));
        }, 2);
        return;
      case Cmd.advanceInstructions:
      case Cmd.executeUntilReturn:
        this.send(frame(cmd, id));
        this.send(frame(Cmd.resumed, EVENT, pcBody(this.pc)));
        this.pc += cmd === Cmd.executeUntilReturn ? 0x10 : 2;
        this.a = 3;
        this.stop();
        return;
      case Cmd.quit:
        return this.send(frame(cmd, id));
      default:
        return this.send(frame(cmd, id, Buffer.alloc(0), 0x83));
    }
  }

  close(): void {
    this.socket?.destroy();
    this.server.close();
  }
}

class FakeDecoder {
  private buf = Buffer.alloc(0);
  push(chunk: Buffer): { id: number; cmd: number; body: Buffer }[] {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out: { id: number; cmd: number; body: Buffer }[] = [];
    while (this.buf.length >= 11) {
      const len = this.buf.readUInt32LE(2);
      if (this.buf.length < 11 + len) break;
      out.push({
        id: this.buf.readUInt32LE(6),
        cmd: this.buf.readUInt8(10),
        body: this.buf.subarray(11, 11 + len),
      });
      this.buf = this.buf.subarray(11 + len);
    }
    return out;
  }
}

describe('ViceSession (fake VICE)', () => {
  let vice: FakeVice;
  let session: ViceSession | undefined;

  afterEach(() => {
    session?.monitor.close();
    vice.close();
  });

  async function start(): Promise<ViceSession> {
    vice = new FakeVice();
    const port = await vice.listen();
    session = await ViceSession.connect({ port, timeoutMs: 2_000 });
    return session;
  }

  it('connects, reads the layout and leaves the machine running', async () => {
    const s = await start();
    expect(s.registerLayout.map((r) => r.name)).toEqual(['PC', 'A']);
    expect(s.bankNames).toEqual(['default', 'cpu']);
    expect(s.isRunning).toBe(true);
    expect(vice.running).toBe(true);
  });

  it('reports a breakpoint stop, hides its own pauses, and reads while running', async () => {
    const s = await start();
    const stops: string[] = [];
    s.on('stopped', (i) => stops.push(i.reason));
    vice.memory.set([0x18, 0x69, 0x02], 0x0820);
    expect([...(await s.readMemory(0x0820, 3))]).toEqual([0x18, 0x69, 0x02]);
    const cp = await s.setCheckpoint({ start: 0x0810, op: CpOp.exec });
    expect(stops).toEqual([]);
    expect(s.isRunning).toBe(true);
    vice.hit(0x0810);
    const stop = await s.waitForStop(1_000);
    expect(stop).toMatchObject({ reason: 'breakpoint', pc: 0x0810, checkpoint: { id: cp.id } });
    expect(stops).toEqual(['breakpoint']);
    expect(s.registersAtStop).toEqual({ PC: 0x0810, A: 0 });
  });

  it('steps and reports reason "step"', async () => {
    const s = await start();
    await s.pause();
    const stop = await s.stepOver();
    expect(stop.reason).toBe('step');
    expect((await s.readRegisters()).A).toBe(3);
    expect((await s.stepOut()).reason).toBe('step');
  });

  it('refuses to step while running', async () => {
    const s = await start();
    await expect(s.stepInstruction()).rejects.toThrow(/Pause/);
  });

  it('pauses with reason "pause" and resumes', async () => {
    const s = await start();
    expect((await s.pause()).reason).toBe('pause');
    expect(s.isRunning).toBe(false);
    await s.resume();
    expect(s.isRunning).toBe(true);
  });

  it('emulates temporary checkpoints: VICE never sees one, and it is deleted on its hit', async () => {
    const s = await start();
    await s.setCheckpoint({ start: 0x0830, op: CpOp.exec, temporary: true });
    expect([...vice.checkpoints.values()]).toEqual([{ start: 0x0830, temporary: false }]);
    vice.hit(0x0830);
    await s.waitForStop(1_000);
    await expect.poll(() => vice.checkpoints.size).toBe(0);
  });

  it('lists checkpoints from a multi-frame reply and maps errors', async () => {
    const s = await start();
    await s.setCheckpoint({ start: 0x1000, op: CpOp.exec });
    await s.setCheckpoint({ start: 0x2000, op: CpOp.exec });
    expect((await s.listCheckpoints()).map((c) => c.start)).toEqual([0x1000, 0x2000]);
    await expect(s.deleteCheckpoint(99)).rejects.toBeInstanceOf(ViceMonitorError);
    await expect(s.deleteCheckpoint(99)).rejects.toThrow(/object does not exist/);
  });

  it('reports an unexplained stop on a KIL opcode as a JAM (VICE 3.10 with -jamaction 2)', async () => {
    const s = await start();
    vice.memory[0x0826] = 0x02; // KIL
    vice.stopAt(0x0826);
    expect(await s.waitForStop(1_000)).toEqual({ pc: 0x0826, reason: 'jam' });
  });

  it('a stop that happens before anyone waits is still returned by waitForStop', async () => {
    const s = await start();
    await s.setCheckpoint({ start: 0x0900, op: CpOp.exec });
    vice.hit(0x0900);
    await new Promise((r) => setTimeout(r, 20));
    expect((await s.waitForStop(100)).pc).toBe(0x0900);
  });
});
