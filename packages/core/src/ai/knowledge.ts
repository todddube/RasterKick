/**
 * Read-only knowledge for agents (spec/04-ai-agents.md §3.1, §3.6): symbols, the memory map of
 * the last build, C64 hardware registers and the 6510 opcode table. Plain data in, plain JSON
 * or Markdown out, so the MCP server can answer with or without a VS Code window.
 */
import { HARDWARE_REGISTERS, hardwareRegister, type HardwareRegister } from '../c64/registers';
import { MNEMONIC_INFO, MODE_SYNTAX, OPCODES, opcodesOf, timing } from '../c64/opcodes';
import type { DebugInfo } from '../kickass/dbg';
import type { Program } from '../lang/program';

const hex4 = (n: number): string => `$${n.toString(16).toUpperCase().padStart(4, '0')}`;

// ── symbols ─────────────────────────────────────────────────────────────────────────────

export interface SymbolReport {
  readonly name: string;
  readonly definitions: {
    file: string;
    line: number;
    kind: string;
    detail: string;
    doc?: string;
    /** Qualified name (`player.x`, `gfx.clear`). */
    qualified: string;
    address?: string;
  }[];
  readonly references: { file: string; line: number }[];
  readonly referenceCount: number;
}

/** Every definition of `name` in the program (scoped names repeat), with its references. */
export function symbolReport(
  program: Program,
  name: string,
  labelAddress: (name: string) => number | undefined = () => undefined,
  maxReferences = 50,
): SymbolReport {
  const definitions: SymbolReport['definitions'] = [];
  const references: { file: string; line: number }[] = [];
  let referenceCount = 0;
  for (const file of program.files) {
    const parsed = program.file(file)!;
    for (const s of parsed.symbols) {
      if (s.name !== name || s.kind === 'multilabel') continue;
      // Qualified name from the owning symbols of the enclosing scopes.
      const owners: string[] = [];
      for (
        let sc: number | undefined = s.scope;
        sc !== undefined && sc !== 0;
        sc = parsed.scopes[sc]?.parent
      ) {
        const owner = parsed.symbols.find((o) => o.owns === sc);
        if (owner) owners.unshift(owner.name);
      }
      const address = s.kind === 'label' || s.kind === 'labelDirective' ? labelAddress(s.name) : undefined;
      definitions.push({
        file,
        line: s.range.start.line + 1,
        kind: s.kind,
        detail: s.detail,
        ...(s.doc ? { doc: s.doc } : {}),
        qualified: [...owners, s.name].join('.'),
        ...(address !== undefined ? { address: hex4(address) } : {}),
      });
      for (const r of program.references({ file, item: s }, false)) {
        referenceCount++;
        if (references.length < maxReferences) references.push({ file: r.file, line: r.item.start.line + 1 });
      }
    }
  }
  return { name, definitions, references, referenceCount };
}

// ── memory map ──────────────────────────────────────────────────────────────────────────

const AREAS: readonly { start: number; end: number; name: string; note: string }[] = [
  {
    start: 0x0000,
    end: 0x00ff,
    name: 'zero page',
    note: '$00/$01 are the CPU port; the KERNAL uses much of it',
  },
  { start: 0x0100, end: 0x01ff, name: 'stack', note: 'the 6510 stack' },
  { start: 0x0200, end: 0x03ff, name: 'KERNAL/BASIC work area', note: 'vectors at $0314–$0333' },
  {
    start: 0x0400,
    end: 0x07ff,
    name: 'default screen',
    note: 'screen RAM $0400–$07E7, sprite pointers $07F8–$07FF',
  },
  { start: 0xa000, end: 0xbfff, name: 'BASIC ROM', note: 'RAM underneath when $01 banks BASIC out' },
  {
    start: 0xd000,
    end: 0xdfff,
    name: 'I/O (or character ROM / RAM)',
    note: 'VIC-II, SID, color RAM, CIAs when $01 has I/O in',
  },
  { start: 0xe000, end: 0xffff, name: 'KERNAL ROM', note: 'RAM underneath when $01 banks the KERNAL out' },
];

export interface MemoryMapReport {
  readonly blocks: {
    segment: string;
    name: string;
    start: string;
    end: string;
    bytes: number;
    drive: boolean;
    /** Where the block's first statement is (not for code inside KickAss.jar). */
    file?: string;
    line?: number;
  }[];
  readonly overlaps: { a: string; b: string; from: string; to: string }[];
  readonly areas: { block: string; area: string; note: string }[];
  readonly free: { start: string; end: string; bytes: number }[];
  readonly totalBytes: number;
}

/** The memory map of a build, from its `.dbg`: blocks, overlaps, special areas, free RAM. */
export function memoryMapReport(info: DebugInfo): MemoryMapReport {
  const raw: {
    segment: string;
    name: string;
    start: number;
    end: number;
    drive: boolean;
    file?: string;
    line?: number;
  }[] = [];
  for (const seg of info.segments) {
    for (const block of seg.blocks) {
      if (!block.ranges.length) continue;
      const start = Math.min(...block.ranges.map((r) => r.start));
      const end = Math.max(...block.ranges.map((r) => r.end));
      const first = [...block.ranges].sort((a, b) => a.start - b.start).find((r) => !r.source.inJar);
      raw.push({
        segment: seg.name,
        name: block.name,
        start,
        end,
        drive: !!seg.dest,
        ...(first ? { file: first.source.path, line: first.line1 } : {}),
      });
    }
  }
  raw.sort((a, b) => a.start - b.start);
  const c64 = raw.filter((b) => !b.drive);
  const overlaps: MemoryMapReport['overlaps'] = [];
  for (let i = 0; i < c64.length; i++) {
    for (let j = i + 1; j < c64.length; j++) {
      const a = c64[i]!;
      const b = c64[j]!;
      if (b.start > a.end) break;
      overlaps.push({ a: a.name, b: b.name, from: hex4(b.start), to: hex4(Math.min(a.end, b.end)) });
    }
  }
  const areas: MemoryMapReport['areas'] = [];
  for (const b of c64) {
    for (const area of AREAS) {
      if (b.start <= area.end && b.end >= area.start)
        areas.push({ block: b.name, area: area.name, note: area.note });
    }
  }
  // Free RAM in the usual program area ($0801–$9FFF and $C000–$CFFF).
  const free: MemoryMapReport['free'] = [];
  for (const [lo, hi] of [
    [0x0801, 0x9fff],
    [0xc000, 0xcfff],
  ] as const) {
    let at: number = lo;
    for (const b of c64) {
      if (b.end < at || b.start > hi) continue;
      if (b.start > at) free.push({ start: hex4(at), end: hex4(b.start - 1), bytes: b.start - at });
      at = Math.max(at, b.end + 1);
    }
    if (at <= hi) free.push({ start: hex4(at), end: hex4(hi), bytes: hi - at + 1 });
  }
  return {
    blocks: raw.map((b) => ({
      segment: b.segment,
      name: b.name,
      start: hex4(b.start),
      end: hex4(b.end),
      bytes: b.end - b.start + 1,
      drive: b.drive,
      ...(b.file ? { file: b.file, line: b.line } : {}),
    })),
    overlaps,
    areas,
    free: free.filter((f) => f.bytes >= 16),
    totalBytes: c64.reduce((n, b) => n + b.end - b.start + 1, 0),
  };
}

// ── hardware and opcodes ────────────────────────────────────────────────────────────────

/** Registers matching an address (`$d020`, `53280`), a name (`EXTCOL`) or a chip (`sid`). */
export function hardwareLookup(query: string): HardwareRegister[] {
  const q = query.trim();
  const num = /^\$([0-9a-f]{1,4})$/i.exec(q)?.[1] ?? /^0x([0-9a-f]{1,4})$/i.exec(q)?.[1];
  if (num) {
    const r = hardwareRegister(parseInt(num, 16));
    return r ? [r] : [];
  }
  if (/^\d+$/.test(q)) {
    const r = hardwareRegister(Number(q));
    return r ? [r] : [];
  }
  const lower = q.toLowerCase().replace(/[\s-]/g, '');
  const chip = HARDWARE_REGISTERS.filter((r) => r.chip.toLowerCase().replace(/[\s-]/g, '') === lower);
  if (chip.length) return chip;
  return HARDWARE_REGISTERS.filter(
    (r) => r.name.toLowerCase() === lower || r.text.toLowerCase().includes(q.toLowerCase()),
  );
}

export interface OpcodeReport {
  readonly mnemonic: string;
  readonly text: string;
  readonly flags: string;
  readonly illegal: boolean;
  readonly modes: { syntax: string; opcode: string; bytes: number; cycles: string }[];
}

/** A mnemonic (`lda`) or an opcode byte (`$a9`). */
export function explainOpcode(query: string): OpcodeReport | undefined {
  const q = query.trim();
  const byte = /^(?:\$|0x)([0-9a-f]{1,2})$/i.exec(q)?.[1];
  const mnemonic = byte !== undefined ? OPCODES[parseInt(byte, 16)]?.mnemonic : q.toUpperCase();
  if (!mnemonic) return undefined;
  const ops = opcodesOf(mnemonic);
  const info = MNEMONIC_INFO[mnemonic];
  if (!ops.length || !info) return undefined;
  return {
    mnemonic,
    text: info.text,
    flags: info.flags,
    illegal: ops.every((o) => o.op.illegal),
    modes: ops.map(({ code, op }) => {
      const t = timing(code);
      return {
        syntax: `${mnemonic.toLowerCase()} ${MODE_SYNTAX[op.mode]}`.trim(),
        opcode: `$${code.toString(16).toUpperCase().padStart(2, '0')}`,
        bytes: op.length,
        cycles: t.cycles ? `${t.cycles}${t.pageCross ? (op.mode === 'rel' ? '+1/+2' : '+1') : ''}` : 'halts',
      };
    }),
  };
}

/** Markdown reference for one chip, for the `rasterkick://hardware/…` resources. */
export function hardwareMarkdown(chip: HardwareRegister['chip'] | 'all'): string {
  const regs = HARDWARE_REGISTERS.filter((r) => chip === 'all' || r.chip === chip);
  const rows = regs.map((r) => `| ${hex4(r.address)} | ${r.name} | ${r.text} |`);
  return [
    `# C64 ${chip === 'all' ? 'hardware' : chip} registers`,
    '',
    '| Address | Name | Meaning |',
    '| --- | --- | --- |',
    ...rows,
  ].join('\n');
}

export function opcodesMarkdown(): string {
  const rows: string[] = [];
  OPCODES.forEach((op, code) => {
    const t = timing(code);
    rows.push(
      `| $${code.toString(16).toUpperCase().padStart(2, '0')} | ${op.mnemonic} ${MODE_SYNTAX[op.mode]} | ${op.length} | ${t.cycles}${t.pageCross ? '+' : ''} | ${op.illegal ? 'illegal' : ''} |`,
    );
  });
  return [
    '# 6510 opcodes',
    '',
    'Cycles: `+` = one more on a page crossing (branches: +1 taken, +2 across a page). NTSC frame: 17095 cycles (65 × 263); PAL: 19656 (63 × 312).',
    '',
    '| Opcode | Instruction | Bytes | Cycles | |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
