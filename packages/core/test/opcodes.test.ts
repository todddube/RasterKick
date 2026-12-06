import { describe, expect, it } from 'vitest';
import {
  basicSysAddress,
  callStackFromStack,
  decode,
  MNEMONIC_INFO,
  opcodesOf,
  timing,
  disassemble,
  formatFlags,
  OPCODES,
} from '../src';

const mem = (bytes: Record<number, number[]>): ((a: number) => number) => {
  const m = new Map<number, number>();
  for (const [at, list] of Object.entries(bytes)) list.forEach((b, i) => m.set(Number(at) + i, b));
  return (a) => m.get(a) ?? 0;
};

describe('6502 opcode table', () => {
  it('has the 151 official opcodes and 105 illegal ones', () => {
    expect(OPCODES.filter((o) => !o.illegal)).toHaveLength(151);
    expect(OPCODES[0xa9]).toMatchObject({ mnemonic: 'LDA', mode: 'imm', length: 2, illegal: false });
    expect(OPCODES[0x6c]).toMatchObject({ mnemonic: 'JMP', mode: 'ind', length: 3 });
    expect(OPCODES[0xa7]).toMatchObject({ mnemonic: 'LAX', illegal: true });
    expect(OPCODES[0xeb]).toMatchObject({ mnemonic: 'SBC', illegal: true });
  });
});

describe('disassembler', () => {
  it('decodes every addressing mode in KickAssembler syntax', () => {
    const read = mem({
      0x0810: [
        0x78, 0xa9, 0x01, 0x8d, 0x20, 0xd0, 0xbd, 0x00, 0x04, 0xb1, 0xfb, 0x6c, 0xfc, 0xff, 0xd0, 0xfe, 0x0a,
      ],
    });
    expect(disassemble(0x0810, 8, read).map((i) => i.text)).toEqual([
      'sei',
      'lda #$01',
      'sta $d020',
      'lda $0400,x',
      'lda ($fb),y',
      'jmp ($fffc)',
      'bne $081e',
      'asl',
    ]);
  });

  it('resolves backward branches', () => {
    expect(decode(0x0900, mem({ 0x0900: [0xd0, 0xfc] }))).toMatchObject({
      text: 'bne $08fe',
      target: 0x08fe,
    });
  });
});

describe('call stack heuristic', () => {
  it('keeps return addresses that follow a JSR and skips pushed data', () => {
    // main $0810: jsr $0830 (returns to $0812); $0830: pha; jsr $0840 (returns to $0834)
    const read = mem({
      0x0810: [0x20, 0x30, 0x08],
      0x0832: [0x20, 0x40, 0x08],
      // SP = $f9: stack $1fa..: return $0834 (lo,hi), pushed A=$55, return $0812
      0x01fa: [0x34, 0x08, 0x55, 0x12, 0x08],
    });
    expect(callStackFromStack(0xf9, read)).toEqual([0x0832, 0x0810]);
  });
});

it('formats the status register', () => {
  expect(formatFlags(0b10100001)).toBe('Nv-bdizC');
});

describe('basicSysAddress', () => {
  it('reads the SYS target of a BasicUpstart line', () => {
    // $0801: 0b 08 0a 00 9e 32 30 36 34 00 00 00  = 10 SYS2064
    const prg = Uint8Array.from([
      0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x34, 0x00, 0x00, 0x00,
    ]);
    expect(basicSysAddress(prg)).toBe(2064);
    expect(basicSysAddress(Uint8Array.from([0x00, 0xc0, 0xa9, 0x00]))).toBeUndefined();
  });
});

describe('timing', () => {
  it('knows base cycles and page-crossing penalties', () => {
    expect(timing(0xa9)).toEqual({ cycles: 2, pageCross: false }); // lda #
    expect(timing(0xbd)).toEqual({ cycles: 4, pageCross: true }); // lda abs,x
    expect(timing(0x9d)).toEqual({ cycles: 5, pageCross: false }); // sta abs,x: always 5
    expect(timing(0x20)).toEqual({ cycles: 6, pageCross: false }); // jsr
    expect(timing(0xd0)).toEqual({ cycles: 2, pageCross: true }); // bne
    expect(opcodesOf('lda').map((o) => o.op.mode)).toEqual([
      'izx',
      'zp',
      'imm',
      'abs',
      'izy',
      'zpx',
      'aby',
      'abx',
    ]);
    expect(Object.keys(MNEMONIC_INFO)).toEqual(expect.arrayContaining(['LDA', 'LAX', 'JAM']));
  });
});
