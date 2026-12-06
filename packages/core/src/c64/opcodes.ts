/**
 * 6502/6510 opcode table (including the stable NMOS "illegal" opcodes the C64 scene uses) and a
 * small disassembler for the debugger's disassembly view and call-stack heuristic.
 */

export type AddressingMode =
  'imp' | 'acc' | 'imm' | 'zp' | 'zpx' | 'zpy' | 'izx' | 'izy' | 'abs' | 'abx' | 'aby' | 'ind' | 'rel';

export interface Opcode {
  readonly mnemonic: string;
  readonly mode: AddressingMode;
  readonly length: 1 | 2 | 3;
  /** Undocumented NMOS opcode. */
  readonly illegal: boolean;
}

// 16 rows of 16: "MNEMONIC mode". Illegal opcodes use the names KickAssembler accepts.
const TABLE = `
BRK imp,ORA izx,JAM imp,SLO izx,NOP zp,ORA zp,ASL zp,SLO zp,PHP imp,ORA imm,ASL acc,ANC imm,NOP abs,ORA abs,ASL abs,SLO abs,
BPL rel,ORA izy,JAM imp,SLO izy,NOP zpx,ORA zpx,ASL zpx,SLO zpx,CLC imp,ORA aby,NOP imp,SLO aby,NOP abx,ORA abx,ASL abx,SLO abx,
JSR abs,AND izx,JAM imp,RLA izx,BIT zp,AND zp,ROL zp,RLA zp,PLP imp,AND imm,ROL acc,ANC imm,BIT abs,AND abs,ROL abs,RLA abs,
BMI rel,AND izy,JAM imp,RLA izy,NOP zpx,AND zpx,ROL zpx,RLA zpx,SEC imp,AND aby,NOP imp,RLA aby,NOP abx,AND abx,ROL abx,RLA abx,
RTI imp,EOR izx,JAM imp,SRE izx,NOP zp,EOR zp,LSR zp,SRE zp,PHA imp,EOR imm,LSR acc,ALR imm,JMP abs,EOR abs,LSR abs,SRE abs,
BVC rel,EOR izy,JAM imp,SRE izy,NOP zpx,EOR zpx,LSR zpx,SRE zpx,CLI imp,EOR aby,NOP imp,SRE aby,NOP abx,EOR abx,LSR abx,SRE abx,
RTS imp,ADC izx,JAM imp,RRA izx,NOP zp,ADC zp,ROR zp,RRA zp,PLA imp,ADC imm,ROR acc,ARR imm,JMP ind,ADC abs,ROR abs,RRA abs,
BVS rel,ADC izy,JAM imp,RRA izy,NOP zpx,ADC zpx,ROR zpx,RRA zpx,SEI imp,ADC aby,NOP imp,RRA aby,NOP abx,ADC abx,ROR abx,RRA abx,
NOP imm,STA izx,NOP imm,SAX izx,STY zp,STA zp,STX zp,SAX zp,DEY imp,NOP imm,TXA imp,XAA imm,STY abs,STA abs,STX abs,SAX abs,
BCC rel,STA izy,JAM imp,AHX izy,STY zpx,STA zpx,STX zpy,SAX zpy,TYA imp,STA aby,TXS imp,TAS aby,SHY abx,STA abx,SHX aby,AHX aby,
LDY imm,LDA izx,LDX imm,LAX izx,LDY zp,LDA zp,LDX zp,LAX zp,TAY imp,LDA imm,TAX imp,LAX imm,LDY abs,LDA abs,LDX abs,LAX abs,
BCS rel,LDA izy,JAM imp,LAX izy,LDY zpx,LDA zpx,LDX zpy,LAX zpy,CLV imp,LDA aby,TSX imp,LAS aby,LDY abx,LDA abx,LDX aby,LAX aby,
CPY imm,CMP izx,NOP imm,DCP izx,CPY zp,CMP zp,DEC zp,DCP zp,INY imp,CMP imm,DEX imp,AXS imm,CPY abs,CMP abs,DEC abs,DCP abs,
BNE rel,CMP izy,JAM imp,DCP izy,NOP zpx,CMP zpx,DEC zpx,DCP zpx,CLD imp,CMP aby,NOP imp,DCP aby,NOP abx,CMP abx,DEC abx,DCP abx,
CPX imm,SBC izx,NOP imm,ISC izx,CPX zp,SBC zp,INC zp,ISC zp,INX imp,SBC imm,NOP imp,SBC imm,CPX abs,SBC abs,INC abs,ISC abs,
BEQ rel,SBC izy,JAM imp,ISC izy,NOP zpx,SBC zpx,INC zpx,ISC zpx,SED imp,SBC aby,NOP imp,ISC aby,NOP abx,SBC abx,INC abx,ISC abx`;

const LENGTH: Record<AddressingMode, 1 | 2 | 3> = {
  imp: 1,
  acc: 1,
  imm: 2,
  zp: 2,
  zpx: 2,
  zpy: 2,
  izx: 2,
  izy: 2,
  rel: 2,
  abs: 3,
  abx: 3,
  aby: 3,
  ind: 3,
};

/** Opcodes that are official on the NMOS 6502 (everything else in TABLE is illegal). */
const LEGAL = new Set(
  (
    '00 01 05 06 08 09 0a 0d 0e 10 11 15 16 18 19 1d 1e 20 21 24 25 26 28 29 2a 2c 2d 2e 30 31 35 36 38 39 3d 3e ' +
    '40 41 45 46 48 49 4a 4c 4d 4e 50 51 55 56 58 59 5d 5e 60 61 65 66 68 69 6a 6c 6d 6e 70 71 75 76 78 79 7d 7e ' +
    '81 84 85 86 88 8a 8c 8d 8e 90 91 94 95 96 98 99 9a 9d a0 a1 a2 a4 a5 a6 a8 a9 aa ac ad ae b0 b1 b4 b5 b6 b8 ' +
    'b9 ba bc bd be c0 c1 c4 c5 c6 c8 c9 ca cc cd ce d0 d1 d5 d6 d8 d9 dd de e0 e1 e4 e5 e6 e8 e9 ea ec ed ee f0 ' +
    'f1 f5 f6 f8 f9 fd fe'
  )
    .split(' ')
    .map((h) => parseInt(h, 16)),
);

export const OPCODES: readonly Opcode[] = TABLE.split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((entry, code) => {
    const [mnemonic = '???', mode = 'imp'] = entry.split(' ') as [string, AddressingMode];
    return { mnemonic, mode, length: LENGTH[mode], illegal: !LEGAL.has(code) };
  });

if (OPCODES.length !== 256) throw new Error(`opcode table has ${OPCODES.length} entries`);

export const JSR = 0x20;

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');
const hex4 = (n: number): string => n.toString(16).padStart(4, '0');

export interface Instruction {
  readonly address: number;
  readonly bytes: readonly number[];
  readonly opcode: Opcode;
  /** KickAssembler syntax, e.g. `lda $d020,x`, `bne $0812`. */
  readonly text: string;
  /** Absolute target of a branch, jump or absolute/zero-page operand, when there is one. */
  readonly target?: number;
}

/** Decodes one instruction from `read(address)` (addresses wrap at $FFFF). */
export function decode(address: number, read: (address: number) => number): Instruction {
  const code = read(address & 0xffff) & 0xff;
  const opcode = OPCODES[code]!;
  const bytes = [code];
  for (let i = 1; i < opcode.length; i++) bytes.push(read((address + i) & 0xffff) & 0xff);
  const lo = bytes[1] ?? 0;
  const word = lo | ((bytes[2] ?? 0) << 8);
  const m = opcode.mnemonic.toLowerCase();
  let operand = '';
  let target: number | undefined;
  switch (opcode.mode) {
    case 'imp':
      break;
    case 'acc':
      operand = '';
      break;
    case 'imm':
      operand = `#$${hex2(lo)}`;
      break;
    case 'zp':
      operand = `$${hex2(lo)}`;
      target = lo;
      break;
    case 'zpx':
      operand = `$${hex2(lo)},x`;
      break;
    case 'zpy':
      operand = `$${hex2(lo)},y`;
      break;
    case 'izx':
      operand = `($${hex2(lo)},x)`;
      break;
    case 'izy':
      operand = `($${hex2(lo)}),y`;
      break;
    case 'abs':
      operand = `$${hex4(word)}`;
      target = word;
      break;
    case 'abx':
      operand = `$${hex4(word)},x`;
      break;
    case 'aby':
      operand = `$${hex4(word)},y`;
      break;
    case 'ind':
      operand = `($${hex4(word)})`;
      break;
    case 'rel':
      target = (address + 2 + (lo < 0x80 ? lo : lo - 0x100)) & 0xffff;
      operand = `$${hex4(target)}`;
      break;
  }
  const text = operand ? `${m} ${operand}` : m;
  return target === undefined ? { address, bytes, opcode, text } : { address, bytes, opcode, text, target };
}

/** Disassembles `count` instructions from `start`. */
export function disassemble(start: number, count: number, read: (address: number) => number): Instruction[] {
  const out: Instruction[] = [];
  let at = start & 0xffff;
  for (let i = 0; i < count; i++) {
    const ins = decode(at, read);
    out.push(ins);
    at = (at + ins.opcode.length) & 0xffff;
  }
  return out;
}

/**
 * Call stack heuristic: the 6502 has no frame pointers, so walk the stack page above SP and
 * keep each 16-bit value whose address minus 2 holds a JSR. Pushed data can produce false
 * positives; the debugger labels these frames as a best guess.
 *
 * @returns the JSR instruction addresses, innermost first.
 */
export function callStackFromStack(sp: number, read: (address: number) => number, maxFrames = 32): number[] {
  const frames: number[] = [];
  let at = (sp & 0xff) + 1;
  while (at < 0xff && frames.length < maxFrames) {
    const ret = read(0x100 + at) | (read(0x100 + at + 1) << 8);
    const jsr = (ret - 2) & 0xffff;
    if (read(jsr) === JSR) {
      frames.push(jsr);
      at += 2;
    } else {
      at += 1;
    }
  }
  return frames;
}

/** The 6510 status register as `NV-BDIZC` with set flags in capitals, e.g. `Nv-bdIzC`. */
export function formatFlags(p: number): string {
  return 'NV-BDIZC'
    .split('')
    .map((f, i) => (f === '-' ? '-' : p & (0x80 >> i) ? f : f.toLowerCase()))
    .join('');
}

const SYS_TOKEN = 0x9e;

/**
 * The machine-code entry of a program that starts with a BASIC `SYS` line (BasicUpstart /
 * BasicUpstart2), read from the .prg bytes (2-byte load address first).
 */
export function basicSysAddress(prg: Uint8Array): number | undefined {
  if (prg.length < 8 || (prg[0]! | (prg[1]! << 8)) !== 0x0801) return undefined;
  let i = 2 + 4; // next-line pointer, line number
  while (prg[i] === 0x20) i++;
  if (prg[i] !== SYS_TOKEN) return undefined;
  i++;
  while (prg[i] === 0x20 || prg[i] === 0x28) i++; // spaces, "("
  let digits = '';
  while (prg[i]! >= 0x30 && prg[i]! <= 0x39) digits += String.fromCharCode(prg[i++]!);
  const n = Number(digits);
  return digits && n <= 0xffff ? n : undefined;
}
