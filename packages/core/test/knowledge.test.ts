import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  explainOpcode,
  hardwareLookup,
  hardwareMarkdown,
  memoryMapReport,
  opcodesMarkdown,
  ParseCache,
  parseDebugDump,
  Program,
  symbolReport,
} from '../src';

const dbg = parseDebugDump(
  readFileSync(fileURLToPath(new URL('./fixtures/kickass-5.25/main.dbg', import.meta.url)), 'utf8'),
);

describe('memoryMapReport', () => {
  it('lists blocks, free RAM and special areas from a real .dbg', () => {
    const m = memoryMapReport(dbg);
    expect(m.blocks.length).toBeGreaterThan(0);
    expect(m.blocks.some((b) => b.drive)).toBe(true); // the fixture has 1541 drive code
    expect(m.totalBytes).toBeGreaterThan(0);
    expect(m.free[0]?.start).toMatch(/^\$/);
    expect(m.overlaps).toEqual([]);
  });
});

describe('symbolReport', () => {
  const P = (p: string): string => resolve(p);
  const files: Record<string, string> = {
    [P('/s/main.asm')]: '#import "lib.asm"\nplayer: {\nx: .byte 0\n}\n    lda player.x\n    jsr clear\n',
    [P('/s/lib.asm')]: '// Clears it.\nclear:\n    rts\n',
  };
  const program = new Program(P('/s/main.asm'), (p) => files[p], new ParseCache());

  it('reports definitions with qualified names, docs, addresses and references', () => {
    const r = symbolReport(program, 'x');
    expect(r.definitions).toEqual([
      expect.objectContaining({ qualified: 'player.x', line: 3, kind: 'label' }),
    ]);
    expect(r.referenceCount).toBe(1);
    const c = symbolReport(program, 'clear', (n) => (n === 'clear' ? 0x0900 : undefined));
    expect(c.definitions[0]).toMatchObject({ doc: 'Clears it.', address: '$0900', file: P('/s/lib.asm') });
    expect(c.references).toEqual([{ file: P('/s/main.asm'), line: 6 }]);
  });
});

describe('hardware and opcodes', () => {
  it('looks registers up by address, name, chip or words', () => {
    expect(hardwareLookup('$d020')[0]?.name).toBe('EXTCOL');
    expect(hardwareLookup('53280')[0]?.name).toBe('EXTCOL');
    expect(hardwareLookup('sid').length).toBeGreaterThan(20);
    expect(hardwareLookup('vic-ii').length).toBe(47);
    expect(hardwareLookup('raster').map((r) => r.name)).toContain('RASTER');
  });

  it('explains mnemonics and opcode bytes', () => {
    expect(explainOpcode('lda')?.modes).toContainEqual({
      syntax: 'lda #$nn',
      opcode: '$A9',
      bytes: 2,
      cycles: '2',
    });
    expect(explainOpcode('$a7')).toMatchObject({ mnemonic: 'LAX', illegal: true });
    expect(explainOpcode('bne')?.modes[0]?.cycles).toBe('2+1/+2');
    expect(explainOpcode('xyz')).toBeUndefined();
  });

  it('renders Markdown references', () => {
    expect(hardwareMarkdown('SID')).toContain('| $D418 | SIGVOL |');
    expect(
      opcodesMarkdown()
        .split('\n')
        .filter((l) => l.startsWith('| $')),
    ).toHaveLength(256);
  });
});
