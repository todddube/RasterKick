import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ParseCache, Program, type Catalog } from '@rasterkick/core';
import {
  completions,
  definition,
  documentSymbols,
  hover,
  numberValue,
  prepareRename,
  rename,
  signatureHelp,
  workspaceSymbols,
  type FeatureContext,
} from '../src/features';

/** Test paths in the platform's own form (C:\\p\\main.asm on Windows). */
const P = (p: string): string => resolve(p);

const FILES: Record<string, string> = {
  [P('/p/main.asm')]: `#import "gfx.asm"
BasicUpstart2(start)
.const BORDER = $d020
// Sets the border.
.macro SetBorder(color, flash) {
    lda #color
    sta BORDER
}
start:
    SetBorder(2, 0)
    jsr gfx.clear
    lda $d012
player: {
x:  .byte 0
y:  .byte 0
}
    lda player.x
`,
  [P('/p/gfx.asm')]: `.namespace gfx {
// Clears the screen.
clear:
    rts
}
`,
};
const read = (p: string): string | undefined => FILES[p];
const program = new Program(P('/p/main.asm'), read, new ParseCache());
const catalog: Catalog = {
  constants: [{ library: 'Math', name: 'PI' }],
  functions: [{ library: 'Math', name: 'sin', arity: 1 }],
  directives: [{ name: '.byte', example: '.byte $01,$02', description: 'Outputs bytes.' }],
};
const ctx: FeatureContext = { catalog, labelAddress: (n) => (n === 'start' ? 0x0810 : undefined) };
const md = (h: ReturnType<typeof hover>): string =>
  h && typeof h.contents === 'object' && 'value' in h.contents ? h.contents.value : '';

describe('hover', () => {
  it('explains mnemonics with opcodes and cycles', () => {
    const h = md(hover(program, P('/p/main.asm'), { line: 11, character: 5 }, ctx)); // lda
    expect(h).toContain('**LDA**: Load A');
    expect(h).toContain('`NZ`');
    expect(h).toMatch(/\| `lda #\$nn` \| \$A9 \| 2 \| 2 \|/);
    expect(h).toMatch(/\| `lda \$nnnn,x` \| \$BD \| 3 \| 4\+1 \|/);
  });

  it('names hardware registers behind numbers and constants', () => {
    expect(md(hover(program, P('/p/main.asm'), { line: 11, character: 10 }, ctx))).toContain('VIC-II RASTER');
    const border = md(hover(program, P('/p/main.asm'), { line: 6, character: 10 }, ctx));
    expect(border).toContain('.const BORDER = $d020');
    expect(border).toContain('Border color');
  });

  it('shows labels with their doc comment, file and assembled address', () => {
    expect(md(hover(program, P('/p/main.asm'), { line: 8, character: 2 }, ctx))).toContain('**$0810**');
    const clear = md(hover(program, P('/p/main.asm'), { line: 10, character: 13 }, ctx));
    expect(clear).toContain('Clears the screen.');
    expect(clear).toContain('gfx.asm');
    expect(md(hover(program, P('/p/main.asm'), { line: 9, character: 6 }, ctx))).toContain(
      '.macro SetBorder(color, flash)',
    );
  });

  it('converts number literals', () => {
    expect(numberValue('$ff')).toBe(255);
    expect(numberValue('= %1010')).toBe(10);
    expect(md(hover(program, P('/p/main.asm'), { line: 2, character: 17 }, ctx))).toContain('`53280`');
  });
});

describe('completion', () => {
  const labels = (line: number, text: string): string[] =>
    completions(program, P('/p/main.asm'), { line, character: text.length }, text, ctx).map((c) => c.label);

  it('offers mnemonics and macros at statement start, symbols and built-ins in operands', () => {
    expect(labels(10, '    ')).toEqual(
      expect.arrayContaining(['lda', 'SetBorder', 'BasicUpstart2', 'start']),
    );
    const operand = labels(10, '    lda ');
    expect(operand).toEqual(expect.arrayContaining(['BORDER', 'PI', 'sin', 'player']));
    expect(operand).not.toContain('lda');
  });

  it('completes members after a dot and directives at statement start', () => {
    expect(labels(16, '    lda player.')).toEqual(['x', 'y']);
    expect(labels(16, '    jsr gfx.')).toEqual(['clear']);
    expect(labels(16, '    .')).toEqual(['.byte']);
  });

  it('inserts a snippet with parameters for macros', () => {
    const item = completions(program, P('/p/main.asm'), { line: 10, character: 4 }, '    ', ctx).find(
      (c) => c.label === 'SetBorder',
    );
    expect(item?.insertText).toBe('SetBorder(${1:color}, ${2:flash})');
  });
});

describe('signature help, outline, rename', () => {
  it('shows the active macro parameter', () => {
    const s = signatureHelp(program, P('/p/main.asm'), { line: 9, character: 17 }, '    SetBorder(2, ', ctx);
    expect(s?.signatures[0]?.label).toBe('SetBorder(color, flash)');
    expect(s?.activeParameter).toBe(1);
  });

  it('nests scoped labels in the outline', () => {
    const outline = documentSymbols(program, P('/p/main.asm'));
    expect(outline.map((s) => s.name)).toEqual(['BORDER', 'SetBorder', 'start', 'player']);
    expect(outline.find((s) => s.name === 'player')?.children?.map((c) => c.name)).toEqual(['x', 'y']);
  });

  it('renames across files and explains refusals', () => {
    const edit = rename(program, P('/p/main.asm'), { line: 10, character: 13 }, 'wipe');
    expect(typeof edit).toBe('object');
    if (typeof edit === 'object')
      expect(Object.keys(edit.changes ?? {}).map((u) => fileURLToPath(u))).toEqual([
        P('/p/gfx.asm'),
        P('/p/main.asm'),
      ]);
    expect(rename(program, P('/p/main.asm'), { line: 8, character: 2 }, 'player')).toMatch(/already defined/);
    expect(prepareRename(program, P('/p/main.asm'), { line: 11, character: 5 })).toMatch(/Nothing/);
  });

  it('goes to an imported file from #import and finds workspace symbols', () => {
    expect(definition(program, P('/p/main.asm'), { line: 0, character: 11 }, ctx)[0]?.uri).toBe(
      pathToFileURL(P('/p/gfx.asm')).href,
    );
    const syms = workspaceSymbols(
      [{ path: P('/p/gfx.asm'), symbols: program.file(P('/p/gfx.asm'))!.symbols }],
      'cle',
    );
    expect(syms.map((s) => s.name)).toEqual(['clear']);
  });
});
