/**
 * VICE binary monitor protocol (API 2), as documented in the VICE manual ("Binary Monitor")
 * and checked live against VICE 3.10 (research/03 §1, research/samples/vice-binmon-probes).
 *
 *   request : 02 | api 02 | body length u32 | request id u32 | command u8 | body
 *   response: 02 | api    | body length u32 | type u8 | error u8 | request id u32 | body
 *
 * Little-endian. Request id 0xffffffff marks an unsolicited event. Pure functions only: no
 * sockets here, so everything is unit-testable.
 */

export const STX = 0x02;
export const API_VERSION = 0x02;
export const EVENT_ID = 0xffffffff;
export const RESPONSE_HEADER = 12;

export const Cmd = {
  memoryGet: 0x01,
  memorySet: 0x02,
  checkpointGet: 0x11,
  checkpointSet: 0x12,
  checkpointDelete: 0x13,
  checkpointList: 0x14,
  checkpointToggle: 0x15,
  conditionSet: 0x22,
  registersGet: 0x31,
  registersSet: 0x32,
  dump: 0x41,
  undump: 0x42,
  resourceGet: 0x51,
  resourceSet: 0x52,
  /** Unsolicited: the CPU jammed (KIL opcode). */
  jam: 0x61,
  /** Unsolicited: the machine stopped (monitor entered). */
  stopped: 0x62,
  /** Unsolicited: the machine resumed. */
  resumed: 0x63,
  advanceInstructions: 0x71,
  keyboardFeed: 0x72,
  executeUntilReturn: 0x73,
  ping: 0x81,
  banksAvailable: 0x82,
  registersAvailable: 0x83,
  displayGet: 0x84,
  viceInfo: 0x85,
  paletteGet: 0x91,
  exit: 0xaa,
  quit: 0xbb,
  reset: 0xcc,
  autostart: 0xdd,
} as const;

export const ERROR_TEXT: Record<number, string> = {
  0x01: 'object does not exist',
  0x02: 'invalid memspace',
  0x80: 'incorrect command length',
  0x81: 'invalid parameter',
  0x82: 'unsupported API version',
  0x83: 'unknown command',
  0x8f: 'command failed',
};

/** 0 = main CPU, 1–4 = drives 8–11. */
export type MemSpace = 0 | 1 | 2 | 3 | 4;

export interface Frame {
  readonly type: number;
  readonly error: number;
  readonly requestId: number;
  readonly body: Buffer;
}

export function encodeRequest(
  requestId: number,
  command: number,
  body: Uint8Array = new Uint8Array(),
): Buffer {
  const head = Buffer.alloc(11);
  head.writeUInt8(STX, 0);
  head.writeUInt8(API_VERSION, 1);
  head.writeUInt32LE(body.length, 2);
  head.writeUInt32LE(requestId >>> 0, 6);
  head.writeUInt8(command, 10);
  return Buffer.concat([head, body]);
}

/** Splits a TCP byte stream into response frames. */
export class FrameDecoder {
  private buffer = Buffer.alloc(0);

  push(chunk: Uint8Array): Frame[] {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : Buffer.from(chunk);
    const frames: Frame[] = [];
    while (this.buffer.length >= RESPONSE_HEADER) {
      if (this.buffer[0] !== STX)
        throw new Error(`VICE monitor: bad frame start 0x${this.buffer[0]?.toString(16)}`);
      const length = this.buffer.readUInt32LE(2);
      if (this.buffer.length < RESPONSE_HEADER + length) break;
      frames.push({
        type: this.buffer.readUInt8(6),
        error: this.buffer.readUInt8(7),
        requestId: this.buffer.readUInt32LE(8),
        body: this.buffer.subarray(RESPONSE_HEADER, RESPONSE_HEADER + length),
      });
      this.buffer = this.buffer.subarray(RESPONSE_HEADER + length);
    }
    return frames;
  }
}

// ── request bodies ──────────────────────────────────────────────────────────────────────

export function memoryGetBody(
  start: number,
  end: number,
  memspace: MemSpace = 0,
  bank = 0,
  sideEffects = false,
): Buffer {
  const b = Buffer.alloc(8);
  b.writeUInt8(sideEffects ? 1 : 0, 0);
  b.writeUInt16LE(start, 1);
  b.writeUInt16LE(end, 3);
  b.writeUInt8(memspace, 5);
  b.writeUInt16LE(bank, 6);
  return b;
}

export function memorySetBody(
  start: number,
  data: Uint8Array,
  memspace: MemSpace = 0,
  bank = 0,
  sideEffects = false,
): Buffer {
  if (!data.length) throw new Error('memorySet: no data');
  const head = memoryGetBody(start, start + data.length - 1, memspace, bank, sideEffects);
  return Buffer.concat([head, data]);
}

/** Checkpoint operations (bit mask). */
export const CpOp = { load: 1, store: 2, exec: 4 } as const;

export interface CheckpointSpec {
  readonly start: number;
  readonly end?: number;
  /** Stop when hit (false = only count / log). */
  readonly stop?: boolean;
  readonly enabled?: boolean;
  /** Bit mask of CpOp. */
  readonly op: number;
  readonly temporary?: boolean;
  readonly memspace?: MemSpace;
}

export function checkpointSetBody(cp: CheckpointSpec): Buffer {
  const b = Buffer.alloc(9);
  b.writeUInt16LE(cp.start, 0);
  b.writeUInt16LE(cp.end ?? cp.start, 2);
  b.writeUInt8(cp.stop === false ? 0 : 1, 4);
  b.writeUInt8(cp.enabled === false ? 0 : 1, 5);
  b.writeUInt8(cp.op, 6);
  b.writeUInt8(cp.temporary ? 1 : 0, 7);
  b.writeUInt8(cp.memspace ?? 0, 8);
  return b;
}

export function u32Body(value: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(value >>> 0, 0);
  return b;
}

export function checkpointToggleBody(id: number, enabled: boolean): Buffer {
  return Buffer.concat([u32Body(id), Buffer.from([enabled ? 1 : 0])]);
}

export function conditionSetBody(id: number, expression: string): Buffer {
  const text = Buffer.from(expression, 'latin1');
  if (text.length > 255) throw new Error('condition too long (max 255 bytes)');
  return Buffer.concat([u32Body(id), Buffer.from([text.length]), text]);
}

export function advanceBody(stepOverSubroutines: boolean, count = 1): Buffer {
  const b = Buffer.alloc(3);
  b.writeUInt8(stepOverSubroutines ? 1 : 0, 0);
  b.writeUInt16LE(count, 1);
  return b;
}

export function registersSetBody(
  memspace: MemSpace,
  values: readonly { id: number; value: number }[],
): Buffer {
  const b = Buffer.alloc(3 + values.length * 4);
  b.writeUInt8(memspace, 0);
  b.writeUInt16LE(values.length, 1);
  values.forEach((v, i) => {
    const at = 3 + i * 4;
    b.writeUInt8(3, at); // item size, excluding this byte
    b.writeUInt8(v.id, at + 1);
    b.writeUInt16LE(v.value, at + 2);
  });
  return b;
}

export function autostartBody(file: string, run = true, fileIndex = 0): Buffer {
  const name = Buffer.from(file, 'utf8');
  if (name.length > 255) throw new Error('autostart: path too long (max 255 bytes)');
  const b = Buffer.alloc(4);
  b.writeUInt8(run ? 1 : 0, 0);
  b.writeUInt16LE(fileIndex, 1);
  b.writeUInt8(name.length, 3);
  return Buffer.concat([b, name]);
}

// ── response bodies ─────────────────────────────────────────────────────────────────────
// Every item carries its own size: read what we know and skip the rest, because VICE appends
// fields without bumping the API version.

export function parseMemory(body: Buffer): Buffer {
  // The length is a u16, so a full 64 KiB read says 0.
  const declared = body.readUInt16LE(0);
  const length = declared === 0 && body.length > 2 ? body.length - 2 : declared;
  return body.subarray(2, 2 + length);
}

export interface CheckpointInfo {
  readonly id: number;
  readonly hit: boolean;
  readonly start: number;
  readonly end: number;
  readonly stop: boolean;
  readonly enabled: boolean;
  readonly op: number;
  readonly temporary: boolean;
  readonly hitCount: number;
  readonly ignoreCount: number;
  readonly hasCondition: boolean;
  readonly memspace: number;
}

export function parseCheckpoint(body: Buffer): CheckpointInfo {
  return {
    id: body.readUInt32LE(0),
    hit: body.readUInt8(4) !== 0,
    start: body.readUInt16LE(5),
    end: body.readUInt16LE(7),
    stop: body.readUInt8(9) !== 0,
    enabled: body.readUInt8(10) !== 0,
    op: body.readUInt8(11),
    temporary: body.readUInt8(12) !== 0,
    hitCount: body.readUInt32LE(13),
    ignoreCount: body.readUInt32LE(17),
    hasCondition: body.readUInt8(21) !== 0,
    memspace: body.length > 22 ? body.readUInt8(22) : 0,
  };
}

/** Register values keyed by VICE register id. */
export function parseRegisters(body: Buffer): Map<number, number> {
  const count = body.readUInt16LE(0);
  const out = new Map<number, number>();
  let at = 2;
  for (let i = 0; i < count && at < body.length; i++) {
    const size = body.readUInt8(at);
    if (at + 1 + size > body.length) break; // truncated item
    out.set(body.readUInt8(at + 1), body.readUInt16LE(at + 2));
    at += 1 + size;
  }
  return out;
}

export interface RegisterInfo {
  readonly id: number;
  readonly bits: number;
  readonly name: string;
}

export function parseRegistersAvailable(body: Buffer): RegisterInfo[] {
  const count = body.readUInt16LE(0);
  const out: RegisterInfo[] = [];
  let at = 2;
  for (let i = 0; i < count && at < body.length; i++) {
    const size = body.readUInt8(at);
    if (at + 1 + size > body.length) break; // truncated item
    const nameLength = body.readUInt8(at + 3);
    out.push({
      id: body.readUInt8(at + 1),
      bits: body.readUInt8(at + 2),
      name: body.toString('latin1', at + 4, at + 4 + nameLength),
    });
    at += 1 + size;
  }
  return out;
}

export interface BankInfo {
  readonly id: number;
  readonly name: string;
}

export function parseBanksAvailable(body: Buffer): BankInfo[] {
  const count = body.readUInt16LE(0);
  const out: BankInfo[] = [];
  let at = 2;
  for (let i = 0; i < count && at < body.length; i++) {
    const size = body.readUInt8(at);
    if (at + 1 + size > body.length) break; // truncated item
    const nameLength = body.readUInt8(at + 3);
    out.push({ id: body.readUInt16LE(at + 1), name: body.toString('latin1', at + 4, at + 4 + nameLength) });
    at += 1 + size;
  }
  return out;
}

export interface ViceInfo {
  readonly version: string;
  readonly svnRevision: number;
}

export function parseViceInfo(body: Buffer): ViceInfo {
  const versionLength = body.readUInt8(0);
  const version = [...body.subarray(1, 1 + versionLength)].join('.');
  const revLength = body.readUInt8(1 + versionLength);
  const svnRevision = revLength >= 4 ? body.readUInt32LE(2 + versionLength) : 0;
  return { version, svnRevision };
}

/** Body of the stopped / resumed / jam events: the program counter. */
export function parsePc(body: Buffer): number {
  return body.readUInt16LE(0);
}

/**
 * Display get (84): a u32 with the length of the fields that follow it, then debug width,
 * height, x and y offset of the inner screen, inner width and height (u16 each), bits per
 * pixel (u8), then the buffer length (u32) and the buffer. Checked live on VICE 3.10.
 */
export function parseDisplay(body: Buffer): {
  width: number;
  height: number;
  innerX: number;
  innerY: number;
  innerWidth: number;
  innerHeight: number;
  pixels: Uint8Array;
} {
  const fieldsLength = body.readUInt32LE(0);
  const width = body.readUInt16LE(4);
  const height = body.readUInt16LE(6);
  const innerX = body.readUInt16LE(8);
  const innerY = body.readUInt16LE(10);
  const innerWidth = body.readUInt16LE(12);
  const innerHeight = body.readUInt16LE(14);
  const at = 4 + fieldsLength;
  const length = body.readUInt32LE(at);
  return {
    width,
    height,
    innerX,
    innerY,
    innerWidth,
    innerHeight,
    pixels: new Uint8Array(body.subarray(at + 4, at + 4 + Math.min(length, width * height))),
  };
}

/** Palette get (91): u16 count, then items of (size u8, r, g, b). */
export function parsePalette(body: Buffer): [number, number, number][] {
  const count = body.readUInt16LE(0);
  const out: [number, number, number][] = [];
  let at = 2;
  for (let i = 0; i < count && at < body.length; i++) {
    const size = body.readUInt8(at);
    out.push([body.readUInt8(at + 1), body.readUInt8(at + 2), body.readUInt8(at + 3)]);
    at += 1 + size;
  }
  return out;
}
