import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lex, parseKickAss, ParseCache, planRename, Program, type Position } from '../src';

const at = (line: number, character: number): Position => ({ line, character });

/** A tiny in-memory project: main.asm imports lib/util.asm. */
/** Test paths in the platform's own form (C:\\p\\main.asm on Windows). */
const P = (p: string): string => resolve(p);

const FILES: Record<string, string> = {
  [P('/p/main.asm')]: `#import "lib/util.asm"
BasicUpstart2(start)
.const BORDER = $d020
// Entry point.
start:
    lda #0
    sta BORDER
    jsr clear
    jsr outer.inner
loop: inc BORDER
!:  dex
    bne !-
    beq !+
    nop
!:  jmp loop
outer: {
inner:
    lda #1
    rts
}
.macro SetBorder(color) {
    lda #color
    sta BORDER
}
    SetBorder(2)
.for (var i = 0; i < 3; i++) { .byte i * 2 }
.namespace gfx {
pixel: .byte 0
}
    lda gfx.pixel
`,
  [P('/p/lib/util.asm')]: `#importonce
// Clears the screen.
clear:
    ldx #0
    lda #$20
!loop:
    sta $0400,x
    inx
    bne !loop-
    rts
`,
};

const read = (p: string): string | undefined => FILES[p];
const program = (): Program => new Program(P('/p/main.asm'), read, new ParseCache());

describe('lexer', () => {
  it('handles comments, strings, numbers, directives, preprocessor and member access', () => {
    expect(lex('.for (var i = 0; i < 3; i++)').filter((x) => x.text === ';')).toHaveLength(2);
    const t = lex(`#import "a.asm" ; old comment\nlda.z $fb // c\n.byte %1010, 'x', 3.5 /* b\n */ x.y`)
      .filter((x) => x.kind !== 'newline' && x.kind !== 'eof')
      .map((x) => `${x.kind}:${x.text}`);
    expect(t).toEqual([
      'preproc:#import',
      'string:"a.asm"',
      'ident:lda',
      'punct:.',
      'ident:z',
      'number:$fb',
      'directive:.byte',
      'number:%1010',
      'punct:,',
      "char:'x'",
      'punct:,',
      'number:3.5',
      'ident:x',
      'punct:.',
      'ident:y',
    ]);
  });

  it('keeps exact positions after a block comment spanning lines', () => {
    const t = lex('/* a\nb */ lda').find((x) => x.text === 'lda')!;
    expect([t.line, t.col]).toEqual([1, 5]);
  });
});

describe('parser', () => {
  const f = parseKickAss(FILES[P('/p/main.asm')]!);
  const names = (kind: string): string[] => f.symbols.filter((s) => s.kind === kind).map((s) => s.name);

  it('finds definitions of every kind', () => {
    expect(names('label')).toEqual(['start', 'loop', 'outer', 'inner', 'pixel']);
    expect(names('const')).toEqual(['BORDER']);
    expect(names('macro')).toEqual(['SetBorder']);
    expect(names('parameter')).toEqual(['color', 'i']);
    expect(names('namespace')).toEqual(['gfx']);
    expect(f.symbols.filter((s) => s.kind === 'multilabel')).toHaveLength(2);
    expect(f.imports.map((i) => i.path)).toEqual(['lib/util.asm']);
  });

  it('records doc comments and details', () => {
    const start = f.symbols.find((s) => s.name === 'start')!;
    expect(start.doc).toBe('Entry point.');
    expect(f.symbols.find((s) => s.name === 'BORDER')?.detail).toBe('= $d020');
    expect(f.symbols.find((s) => s.name === 'SetBorder')?.params).toEqual(['color']);
  });

  it('records references with qualified paths, not index registers or mnemonics', () => {
    const paths = f.refs.map((r) => r.path.join('.'));
    expect(paths).toContain('outer.inner');
    expect(paths).toContain('gfx.pixel');
    expect(paths).toContain('BasicUpstart2');
    expect(paths).not.toContain('x');
    expect(paths).not.toContain('lda');
    expect(f.multiRefs.map((m) => m.direction)).toEqual([-1, 1]);
  });

  it('gives a label with a block its own scope', () => {
    const outer = f.symbols.find((s) => s.name === 'outer')!;
    const inner = f.symbols.find((s) => s.name === 'inner')!;
    expect(outer.owns).toBe(inner.scope);
  });
});

describe('root-scope names and else', () => {
  it('puts @names in the root scope and treats else as a keyword', () => {
    const f = parseKickAss(
      '.namespace lib {\n.pseudocommand @mov a:b {\n lda a\n}\n.function @half(x) { .return x/2 }\n}\n.if (1) { nop } else { nop }\n',
    );
    expect(f.symbols.filter((s) => s.scope === 0).map((s) => s.name)).toEqual(['lib', 'mov', 'half']);
    expect(f.refs.map((r) => r.path[0])).not.toContain('else');
  });
});

describe('Program', () => {
  it('follows #import, including from library directories', () => {
    expect(program().files).toEqual([P('/p/main.asm'), P('/p/lib/util.asm')]);
    const viaLib = new Program(
      P('/q/main.asm'),
      (p) =>
        p === P('/q/main.asm')
          ? '#import "util.asm"\n'
          : p === P('/lib2/util.asm')
            ? FILES[P('/p/lib/util.asm')]
            : undefined,
      new ParseCache(),
      [P('/lib2')],
    );
    expect(viaLib.files).toEqual([P('/q/main.asm'), P('/lib2/util.asm')]);
    expect(
      new Program(
        P('/q/main.asm'),
        (p) => (p === P('/q/main.asm') ? '#import "nope.asm"\n' : undefined),
        new ParseCache(),
      ).missingImports,
    ).toHaveLength(1);
  });

  it('goes to definitions across files, into scopes and namespaces', () => {
    const p = program();
    expect(p.definitionAt(P('/p/main.asm'), at(7, 9))).toMatchObject({
      file: P('/p/lib/util.asm'),
      item: { name: 'clear' },
    });
    expect(p.definitionAt(P('/p/main.asm'), at(8, 15))?.item.name).toBe('inner'); // jsr outer.inner (on "inner")
    expect(p.definitionAt(P('/p/main.asm'), at(8, 9))?.item.name).toBe('outer');
    expect(p.definitionAt(P('/p/main.asm'), at(29, 12))?.item.name).toBe('pixel'); // lda gfx.pixel
    expect(p.definitionAt(P('/p/main.asm'), at(21, 10))?.item).toMatchObject({
      name: 'color',
      kind: 'parameter',
    });
    expect(p.definitionAt(P('/p/main.asm'), at(22, 9))?.item.name).toBe('BORDER'); // inside the macro
  });

  it('resolves multi-labels by direction', () => {
    const p = program();
    expect(p.definitionAt(P('/p/main.asm'), at(11, 9))?.item.range.start.line).toBe(10); // bne !-
    expect(p.definitionAt(P('/p/main.asm'), at(12, 9))?.item.range.start.line).toBe(14); // beq !+
    expect(p.definitionAt(P('/p/lib/util.asm'), at(8, 9))?.item.name).toBe('loop'); // bne !loop-
  });

  it('finds every reference, across files', () => {
    const p = program();
    const border = p.definitionAt(P('/p/main.asm'), at(2, 8))!;
    const refs = p.references(border, false).map((r) => r.item.start.line);
    expect(refs).toEqual([6, 9, 22]);
    const clear = p.definitionAt(P('/p/lib/util.asm'), at(2, 1))!;
    expect(p.references(clear, true).map((r) => r.file)).toEqual([P('/p/lib/util.asm'), P('/p/main.asm')]);
  });

  it('renames across files and refuses clashes and bad names', () => {
    const p = program();
    const inner = p.definitionAt(P('/p/main.asm'), at(16, 1))!;
    expect(planRename(p, inner, 'deep').edits.map((e) => e.item.start.line)).toEqual([16, 8]);
    const start = p.definitionAt(P('/p/main.asm'), at(4, 1))!;
    expect(planRename(p, start, 'loop').error).toMatch(/already defined/);
    expect(planRename(p, start, 'clear').error).toMatch(/already defined/); // in the imported file
    expect(planRename(p, start, '9lives').error).toMatch(/not a valid/);
  });

  it('lists the symbols visible at a position, innermost first', () => {
    const p = program();
    const names = p.visibleAt(P('/p/main.asm'), at(21, 4)).map((s) => s.item.name);
    expect(names[0]).toBe('color');
    expect(names).toEqual(expect.arrayContaining(['BORDER', 'start', 'clear', 'gfx']));
    expect(names).not.toContain('inner');
  });
});
