/**
 * Kick Assembler source model for the language server (spec C3): definitions, references,
 * scopes and imports of one file. Statement-level and error-tolerant: unknown syntax is
 * skipped, never fatal. Expressions are not evaluated; we only need names and where they are.
 */
import { OPCODES } from '../c64/opcodes';
import { lex, type Token } from './lexer';

export interface Position {
  readonly line: number;
  readonly character: number;
}

export interface Range {
  readonly start: Position;
  readonly end: Position;
}

export type SymbolKind =
  | 'label' // name:
  | 'labelDirective' // .label name = …
  | 'const'
  | 'var'
  | 'macro'
  | 'function'
  | 'pseudocommand'
  | 'namespace'
  | 'enumValue'
  | 'struct'
  | 'segment'
  | 'parameter' // macro / function / pseudocommand / .for variable
  | 'define' // #define
  | 'multilabel'; // !name: / !:

export interface SymbolDef {
  readonly name: string;
  readonly kind: SymbolKind;
  /** Range of the name. */
  readonly range: Range;
  /** Scope the symbol is defined in. */
  readonly scope: number;
  /** For labels with a block, macros, namespaces…: the scope it owns (`outer.inner`). */
  readonly owns?: number;
  /** Parameters of a macro / function / pseudocommand. */
  readonly params?: readonly string[];
  /** The source line after the name, trimmed (`= $d020`, `(x, y)`), for hovers and outlines. */
  readonly detail: string;
  /** Doc comment: the `//` lines directly above the definition. */
  readonly doc?: string;
}

export interface SymbolRef {
  /** Qualified name split on dots: `outer.inner` → ['outer', 'inner']. */
  readonly path: readonly string[];
  /** Range of each segment. */
  readonly ranges: readonly Range[];
  readonly scope: number;
  /** `call`: `name(…)` (macro, function or built-in); `pseudo`: pseudo-command statement. */
  readonly kind: 'value' | 'call' | 'pseudo';
}

export interface MultiLabelRef {
  /** '' for `!+` / `!-`, else the name in `!name+`. */
  readonly name: string;
  /** +1 / +2 … forward, -1 / -2 … backward. */
  readonly direction: number;
  readonly range: Range;
  readonly scope: number;
}

export interface Scope {
  readonly id: number;
  readonly parent: number | undefined;
  readonly kind: 'root' | 'block' | 'namespace' | 'macro' | 'function' | 'pseudocommand' | 'for' | 'label';
  readonly name?: string;
  readonly range: Range;
}

export interface ImportDirective {
  readonly path: string;
  readonly range: Range;
  readonly kind: '#import' | '#importonce' | '#importif' | '.import';
}

export interface ParsedFile {
  readonly symbols: readonly SymbolDef[];
  readonly refs: readonly SymbolRef[];
  readonly multiRefs: readonly MultiLabelRef[];
  readonly scopes: readonly Scope[];
  readonly imports: readonly ImportDirective[];
  readonly importOnce: boolean;
  readonly tokens: readonly Token[];
}

export const MNEMONICS: ReadonlySet<string> = new Set(OPCODES.map((o) => o.mnemonic.toLowerCase()));
/** Mnemonics KickAss accepts besides the table's (alternative illegal names, 65C02 basics). */
for (const m of ['dop', 'top', 'kil', 'hlt', 'lse', 'lxa', 'sbx', 'isb', 'ins', 'asr', 'shs', 'sha', 'bra']) {
  (MNEMONICS as Set<string>).add(m);
}

const REGISTER_INDEX = new Set(['x', 'y']);

const pos = (t: Token): Position => ({ line: t.line, character: t.col });
const rangeOf = (t: Token): Range => ({
  start: pos(t),
  end: { line: t.line, character: t.col + t.text.length },
});

class Parser {
  private i = 0;
  readonly symbols: SymbolDef[] = [];
  readonly refs: SymbolRef[] = [];
  readonly multiRefs: MultiLabelRef[] = [];
  readonly scopes: Scope[] = [];
  readonly imports: ImportDirective[] = [];
  importOnce = false;
  private stack: number[] = [];
  /** Scope kind/name/params to open at the next `{`. */
  private pending:
    | { kind: Scope['kind']; name?: string; owner?: SymbolDef; params?: { name: string; tok: Token }[] }
    | undefined;
  /** File-wide namespace (`.filenamespace`) and scopes opened without braces. */
  private readonly scopeEnds = new Map<number, Position>();
  private readonly lines: string[];

  constructor(
    private readonly tokens: readonly Token[],
    text: string,
  ) {
    this.lines = text.split('\n');
    this.openScope('root', undefined, { line: 0, character: 0 });
  }

  /** The current token (a method, not a getter, so TypeScript does not narrow it across `this.i++`). */
  private cur(): Token {
    return this.tokens[this.i]!;
  }

  private peek(n = 1): Token {
    return this.tokens[Math.min(this.i + n, this.tokens.length - 1)]!;
  }

  private get scope(): number {
    return this.stack[this.stack.length - 1]!;
  }

  private openScope(kind: Scope['kind'], name: string | undefined, start: Position): number {
    const id = this.scopes.length;
    const parent = this.stack.length ? this.scope : undefined;
    this.scopes.push({ id, parent, kind, ...(name ? { name } : {}), range: { start, end: start } });
    this.stack.push(id);
    return id;
  }

  private closeScope(end: Position): void {
    if (this.stack.length <= 1) return; // stray `}`
    const id = this.stack.pop()!;
    this.scopeEnds.set(id, end);
  }

  private define(
    tok: Token,
    kind: SymbolKind,
    extra: { owns?: number; params?: string[]; scope?: number } = {},
  ): SymbolDef {
    const lineText = this.lines[tok.line] ?? '';
    const detail = lineText
      .slice(tok.col + tok.text.length)
      .replace(/\/\/.*$/, '')
      .replace(/^\s*:/, '')
      .trim();
    const def: SymbolDef = {
      name: tok.text,
      kind,
      range: rangeOf(tok),
      scope: extra.scope ?? this.scope,
      ...(extra.owns !== undefined ? { owns: extra.owns } : {}),
      ...(extra.params ? { params: extra.params } : {}),
      detail,
      ...(kind === 'parameter' ? {} : this.docAbove(tok.line)),
    };
    this.symbols.push(def);
    return def;
  }

  /** `//` comment lines directly above `line` (no blank line between). */
  private docAbove(line: number): { doc?: string } {
    const out: string[] = [];
    for (let l = line - 1; l >= 0; l--) {
      const m = /^\s*(?:\/\/|;)\s?(.*)$/.exec(this.lines[l] ?? '');
      if (!m) break;
      if (/^[=\-*#~]{6,}\s*$/.test(m[1] ?? '')) break; // a banner rule ends the doc block
      out.unshift(m[1] ?? '');
    }
    const doc = out.join('\n').trim();
    return doc ? { doc } : {};
  }

  parse(): void {
    while (this.cur().kind !== 'eof') this.statement();
    const end = pos(this.cur());
    while (this.stack.length > 1) this.closeScope(end);
    this.scopeEnds.set(0, end);
    for (let k = 0; k < this.scopes.length; k++) {
      const s = this.scopes[k]!;
      this.scopes[k] = { ...s, range: { start: s.range.start, end: this.scopeEnds.get(k) ?? end } };
    }
  }

  private atStatementEnd(): boolean {
    const t = this.cur();
    return (
      t.kind === 'newline' || t.kind === 'eof' || (t.kind === 'punct' && (t.text === '{' || t.text === '}'))
    );
  }

  /** One statement (or a brace). */
  private statement(): void {
    const t = this.cur();
    if (t.kind === 'newline') {
      this.i++;
      return;
    }
    if (t.kind === 'punct' && t.text === '{') {
      this.openBrace();
      return;
    }
    if (t.kind === 'punct' && t.text === '}') {
      this.closeScope({ line: t.line, character: t.col + 1 });
      this.i++;
      return;
    }

    // Labels: `name:` (not `name::`), multi-labels `!name:` / `!:`
    if (
      t.kind === 'ident' &&
      this.peek().kind === 'punct' &&
      this.peek().text === ':' &&
      !MNEMONICS.has(t.text.toLowerCase())
    ) {
      const def = this.define(t, 'label');
      this.i += 2;
      if (this.cur().kind === 'punct' && this.cur().text === '{')
        this.pending = { kind: 'label', name: def.name, owner: def };
      return; // the rest of the line is a new statement
    }
    if (
      t.kind === 'punct' &&
      t.text === '@' &&
      this.peek().kind === 'ident' &&
      this.peek().glued &&
      this.peek(2).kind === 'punct' &&
      this.peek(2).text === ':'
    ) {
      const def = this.define(this.peek(), 'label', { scope: 0 });
      this.i += 3;
      if (this.cur().kind === 'punct' && this.cur().text === '{')
        this.pending = { kind: 'label', name: def.name, owner: def };
      return;
    }
    if (t.kind === 'punct' && t.text === '!') {
      const n = this.peek();
      if (n.kind === 'punct' && n.text === ':') {
        this.symbols.push({ name: '', kind: 'multilabel', range: rangeOf(t), scope: this.scope, detail: '' });
        this.i += 2;
        return;
      }
      if (n.kind === 'ident' && n.glued && this.peek(2).kind === 'punct' && this.peek(2).text === ':') {
        this.define(n, 'multilabel');
        this.i += 3;
        return;
      }
    }

    if (t.kind === 'preproc') {
      this.preprocessor();
      return;
    }
    if (t.kind === 'directive') {
      this.directive();
      return;
    }
    if (t.kind === 'ident' && t.text === 'else') {
      this.i++; // `} else {` (also `.else`)
      this.expression();
      return;
    }
    if (t.kind === 'ident') {
      const lower = t.text.toLowerCase();
      if (MNEMONICS.has(lower)) {
        this.i++;
        // Addressing-mode suffix: lda.z, jmp.abs …
        if (
          this.cur().kind === 'punct' &&
          this.cur().text === '.' &&
          this.cur().glued &&
          this.peek().kind === 'ident'
        )
          this.i += 2;
        this.expression({ instruction: true });
        return;
      }
      // Macro call `name(…)`, or pseudo-command `name arg : arg`
      const call = this.peek().kind === 'punct' && this.peek().text === '(';
      this.reference({ kind: call ? 'call' : 'pseudo' });
      this.expression();
      return;
    }
    if (t.kind === 'punct' && t.text === ':' && this.peek().kind === 'ident') {
      this.i++; // `:MacroName(…)` (old call syntax)
      this.reference({ kind: 'call' });
      this.expression();
      return;
    }
    // Anything else (`*=$0810`, stray tokens): scan it as an expression.
    this.expression();
  }

  private openBrace(): void {
    const t = this.cur();
    const p = this.pending;
    this.pending = undefined;
    const id = this.openScope(p?.kind ?? 'block', p?.name, pos(t));
    if (p?.owner) {
      const k = this.symbols.indexOf(p.owner);
      this.symbols[k] = { ...p.owner, owns: id };
    }
    for (const param of p?.params ?? []) this.define(param.tok, 'parameter', { scope: id });
    this.i++;
  }

  private preprocessor(): void {
    const t = this.cur();
    const name = t.text.toLowerCase();
    this.i++;
    if (name === '#importonce') {
      this.importOnce = true;
    } else if (name === '#import' || name === '#importif') {
      if (name === '#importif') {
        // #importif CONDITION "file"
        while (!this.atStatementEnd() && this.cur().kind !== 'string') {
          if (this.cur().kind === 'ident') this.reference({ kind: 'value' });
          else this.i++;
        }
      }
      if (this.cur().kind === 'string') {
        this.imports.push({
          path: unquote(this.cur().text),
          range: rangeOf(this.cur()),
          kind: name as '#import' | '#importif',
        });
        this.i++;
      }
    } else if (name === '#define' || name === '#undef') {
      if (this.cur().kind === 'ident') {
        if (name === '#define') this.define(this.cur(), 'define', { scope: 0 });
        else this.reference({ kind: 'value' });
        this.i++;
      }
    } else if (name === '#if' || name === '#elif') {
      this.expression();
      return;
    }
    this.skipStatement();
  }

  private directive(): void {
    const t = this.cur();
    const d = t.text.toLowerCase();
    this.i++;
    switch (d) {
      case '.label':
      case '.const':
      case '.var': {
        const root = this.rootPrefix();
        if (this.cur().kind === 'ident') {
          const kind = d === '.label' ? 'labelDirective' : d === '.const' ? 'const' : 'var';
          this.define(this.cur(), kind, root ? { scope: 0 } : {});
          this.i++;
        }
        this.expression();
        return;
      }
      case '.macro':
      case '.function': {
        const root = this.rootPrefix();
        if (this.cur().kind !== 'ident') return this.skipStatement();
        const nameTok = this.cur();
        this.i++;
        const params = this.paramList();
        const def = this.define(nameTok, d === '.macro' ? 'macro' : 'function', {
          params: params.map((p) => p.name),
          ...(root ? { scope: 0 } : {}),
        });
        this.pending = { kind: d === '.macro' ? 'macro' : 'function', name: def.name, owner: def, params };
        this.skipToBraceOrEnd();
        return;
      }
      case '.pseudocommand': {
        const root = this.rootPrefix();
        if (this.cur().kind !== 'ident') return this.skipStatement();
        const nameTok = this.cur();
        this.i++;
        const params: { name: string; tok: Token }[] = [];
        while (!this.atStatementEnd()) {
          if (this.cur().kind === 'ident') params.push({ name: this.cur().text, tok: this.cur() });
          this.i++;
        }
        const def = this.define(nameTok, 'pseudocommand', {
          params: params.map((p) => p.name),
          ...(root ? { scope: 0 } : {}),
        });
        this.pending = { kind: 'pseudocommand', name: def.name, owner: def, params };
        return;
      }
      case '.namespace':
      case '.filenamespace': {
        if (this.cur().kind !== 'ident') return this.skipStatement();
        const def = this.define(this.cur(), 'namespace');
        this.i++;
        if (d === '.filenamespace') {
          // The rest of the file.
          const id = this.openScope('namespace', def.name, pos(this.cur()));
          const k = this.symbols.indexOf(def);
          this.symbols[k] = { ...def, owns: id };
        } else {
          this.pending = { kind: 'namespace', name: def.name, owner: def };
        }
        this.skipToBraceOrEnd();
        return;
      }
      case '.for': {
        // .for (var i = 0; i < 8; i++) { … }
        const params: { name: string; tok: Token }[] = [];
        while (!this.atStatementEnd()) {
          if (this.cur().kind === 'ident' && this.cur().text === 'var' && this.peek().kind === 'ident') {
            params.push({ name: this.peek().text, tok: this.peek() });
            this.i += 2;
            continue;
          }
          if (this.cur().kind === 'ident' && params.some((p) => p.name === this.cur().text)) {
            this.i++; // the loop variable inside the header
            continue;
          }
          this.expressionToken();
        }
        this.pending = { kind: 'for', params };
        return;
      }
      case '.enum': {
        // .enum { A, B = 3, C }: values in the current scope (no scope of its own)
        if (this.cur().kind === 'punct' && this.cur().text === '{') {
          this.i++;
          let atItem = true;
          while (this.cur().kind !== 'eof' && !(this.cur().kind === 'punct' && this.cur().text === '}')) {
            if (atItem && this.cur().kind === 'ident') {
              this.define(this.cur(), 'enumValue');
              atItem = false;
            } else if (this.cur().kind === 'punct' && this.cur().text === ',') atItem = true;
            else if (this.cur().kind === 'ident') this.reference({ kind: 'value' });
            if (this.cur().kind !== 'eof') this.i++;
          }
          if (this.cur().kind !== 'eof') this.i++;
        }
        return;
      }
      case '.struct': {
        if (this.cur().kind === 'ident') {
          this.define(this.cur(), 'struct');
          this.i++;
        }
        // Field names are not symbols in scope.
        this.skipStatementIncludingBraces();
        return;
      }
      case '.segmentdef': {
        if (this.cur().kind === 'ident') {
          this.define(this.cur(), 'segment', { scope: 0 });
          this.i++;
        }
        this.expression();
        return;
      }
      case '.segment':
      case '.segmentout': {
        if (this.cur().kind === 'ident') this.reference({ kind: 'value' });
        this.expression();
        return;
      }
      case '.import': {
        // .import source "file" / .import binary "file" / .import c64 "file"
        const kind = this.cur().kind === 'ident' ? this.cur().text.toLowerCase() : '';
        if (this.cur().kind === 'ident') this.i++;
        if (kind === 'source' && this.cur().kind === 'string') {
          this.imports.push({ path: unquote(this.cur().text), range: rangeOf(this.cur()), kind: '.import' });
        }
        this.skipStatement();
        return;
      }
      case '.fill':
      case '.fillword':
      case '.lohifill': {
        // `i` is the implicit index: `.fill 256, sin(toRadians(i * 360 / 256))`
        const from = this.refs.length;
        this.expression();
        for (let k = this.refs.length - 1; k >= from; k--) {
          if (this.refs[k]!.path.length === 1 && this.refs[k]!.path[0] === 'i') this.refs.splice(k, 1);
        }
        return;
      }
      case '.if':
      case '.while':
      case '.else':
      case '.eval':
      case '.return':
      default:
        this.expression();
        return;
    }
  }

  /** `@name` defines `name` in the root scope (KickAss). Consumes the `@`. */
  private rootPrefix(): boolean {
    if (
      this.cur().kind === 'punct' &&
      this.cur().text === '@' &&
      this.peek().kind === 'ident' &&
      this.peek().glued
    ) {
      this.i++;
      return true;
    }
    return false;
  }

  /** `(a, b, c)` after a macro or function name. */
  private paramList(): { name: string; tok: Token }[] {
    const params: { name: string; tok: Token }[] = [];
    if (!(this.cur().kind === 'punct' && this.cur().text === '(')) return params;
    this.i++;
    while (!this.atStatementEnd() && !(this.cur().kind === 'punct' && this.cur().text === ')')) {
      if (this.cur().kind === 'ident') params.push({ name: this.cur().text, tok: this.cur() });
      this.i++;
    }
    if (this.cur().kind === 'punct' && this.cur().text === ')') this.i++;
    return params;
  }

  private skipToBraceOrEnd(): void {
    while (!this.atStatementEnd()) this.i++;
  }

  private skipStatement(): void {
    while (!this.atStatementEnd()) this.i++;
  }

  private skipStatementIncludingBraces(): void {
    let depth = 0;
    while (this.cur().kind !== 'eof') {
      if (this.cur().kind === 'punct' && this.cur().text === '{') depth++;
      else if (this.cur().kind === 'punct' && this.cur().text === '}') {
        depth--;
        if (depth <= 0) {
          this.i++;
          return;
        }
      } else if (depth === 0 && this.cur().kind === 'newline') return;
      this.i++;
    }
  }

  /** Collects references up to the end of the statement. */
  private expression(opts: { instruction?: boolean } = {}): void {
    while (!this.atStatementEnd()) this.expressionToken(opts);
  }

  private bracketDepth = 0;

  private expressionToken(opts: { instruction?: boolean } = {}): void {
    const t = this.cur();
    if (t.kind === 'ident') {
      const prev = this.tokens[this.i - 1];
      const n = this.peek();
      // `lda $0400,x`: index register
      if (opts.instruction && prev?.text === ',' && REGISTER_INDEX.has(t.text.toLowerCase())) {
        this.i++;
        return;
      }
      // Named argument `start=$1000` inside [] / ()
      if (this.bracketDepth > 0 && n.kind === 'punct' && n.text === '=') {
        this.i++;
        return;
      }
      this.reference({ kind: n.kind === 'punct' && n.text === '(' ? 'call' : 'value' });
      return;
    }
    if (t.kind === 'punct') {
      if (t.text === '[' || t.text === '(') this.bracketDepth++;
      else if ((t.text === ']' || t.text === ')') && this.bracketDepth > 0) this.bracketDepth--;
      // Multi-label references: !+  !--  !name+  !name-
      if (t.text === '!') {
        const n = this.peek();
        const sign = (tok: Token): boolean =>
          tok.kind === 'punct' && tok.glued && /^(\+\+?|--?)$/.test(tok.text);
        let name = '';
        let j = this.i + 1;
        if (n.kind === 'ident' && n.glued) {
          name = n.text;
          j++;
        }
        let dir = 0;
        while (sign(this.tokens[j]!)) {
          const s = this.tokens[j]!.text;
          dir += (s.startsWith('+') ? 1 : -1) * s.length;
          j++;
        }
        if (dir !== 0) {
          const last = this.tokens[j - 1]!;
          this.multiRefs.push({
            name,
            direction: dir,
            range: { start: pos(t), end: { line: last.line, character: last.col + last.text.length } },
            scope: this.scope,
          });
          this.i = j;
          return;
        }
      }
    }
    this.i++;
  }

  /** A possibly qualified name at the cursor: `a`, `a.b.c`. */
  private reference(opts: { kind: SymbolRef['kind'] }): void {
    const path: string[] = [this.cur().text];
    const ranges: Range[] = [rangeOf(this.cur())];
    this.i++;
    while (
      this.cur().kind === 'punct' &&
      this.cur().text === '.' &&
      this.cur().glued &&
      this.peek().kind === 'ident' &&
      this.peek().glued
    ) {
      path.push(this.peek().text);
      ranges.push(rangeOf(this.peek()));
      this.i += 2;
    }
    const kind =
      opts.kind === 'value' && this.cur().kind === 'punct' && this.cur().text === '(' ? 'call' : opts.kind;
    this.refs.push({ path, ranges, scope: this.scope, kind });
  }
}

function unquote(s: string): string {
  return s.replace(/^@?"/, '').replace(/"$/, '');
}

export function parseKickAss(text: string): ParsedFile {
  const tokens = lex(text);
  const p = new Parser(tokens, text);
  p.parse();
  return {
    symbols: p.symbols,
    refs: p.refs,
    multiRefs: p.multiRefs,
    scopes: p.scopes,
    imports: p.imports,
    importOnce: p.importOnce,
    tokens,
  };
}
