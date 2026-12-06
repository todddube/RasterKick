/**
 * Kick Assembler lexer for the language server: error-tolerant, position-exact (0-based line
 * and UTF-16 column, like LSP), and it never throws. Comments: `//`, `/* *\/` and `;`.
 */

export type TokenKind =
  | 'ident'
  | 'directive' // .byte, .label, .macro …
  | 'preproc' // #import, #if …
  | 'number'
  | 'string'
  | 'char'
  | 'punct'
  | 'newline'
  | 'eof';

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly line: number;
  readonly col: number;
  readonly offset: number;
  /** True when no whitespace separates this token from the previous one. */
  readonly glued: boolean;
}

const PUNCT3 = ['<<=', '>>='];
const PUNCT2 = ['==', '!=', '<=', '>=', '<<', '>>', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '::'];

const isIdentStart = (c: string): boolean => /[A-Za-z_@]/.test(c);
const isIdent = (c: string): boolean => /[A-Za-z0-9_]/.test(c);

export function lex(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 0;
  let lineStart = 0;
  let glued = false;
  /** Statement start: beginning of a line, or after `{` / `}`. */
  let atStatementStart = true;
  /** Inside `( … )`, `;` separates (`.for (var i = 0; i < 8; i++)`); elsewhere it starts a comment. */
  let parens = 0;

  const push = (kind: TokenKind, start: number, end: number): void => {
    tokens.push({ kind, text: text.slice(start, end), line, col: start - lineStart, offset: start, glued });
    glued = true;
    atStatementStart =
      kind === 'newline' || (kind === 'punct' && (text[start] === '{' || text[start] === '}'));
  };

  while (i < text.length) {
    const c = text[i]!;
    const next = text[i + 1] ?? '';

    if (c === '\n') {
      parens = 0; // an unbalanced `(` must not swallow later comments
      push('newline', i, i + 1);
      i++;
      line++;
      lineStart = i;
      glued = false;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      i++;
      glued = false;
      continue;
    }
    // Comments
    if ((c === '/' && next === '/') || (c === ';' && parens === 0)) {
      while (i < text.length && text[i] !== '\n') i++;
      glued = false;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') {
          // Keep line bookkeeping; a block comment does not end a statement.
          line++;
          lineStart = i + 1;
        }
        i++;
      }
      i += 2;
      glued = false;
      continue;
    }
    // Strings: "…", @"…" (escapes)
    if (c === '"' || (c === '@' && next === '"')) {
      const start = i;
      i += c === '@' ? 2 : 1;
      while (i < text.length && text[i] !== '"' && text[i] !== '\n') {
        if (text[i] === '\\') i++;
        i++;
      }
      if (text[i] === '"') i++;
      push('string', start, i);
      continue;
    }
    if (c === "'") {
      const start = i;
      i++;
      while (i < text.length && text[i] !== "'" && text[i] !== '\n') {
        if (text[i] === '\\') i++;
        i++;
      }
      if (text[i] === "'") i++;
      push('char', start, i);
      continue;
    }
    // Numbers: $hex, %bin (only where a value can start), decimal, float
    if (c === '$' && /[0-9A-Fa-f]/.test(next)) {
      const start = i++;
      while (/[0-9A-Fa-f]/.test(text[i] ?? '')) i++;
      push('number', start, i);
      continue;
    }
    if (c === '%' && /[01]/.test(next) && !valueBefore(tokens)) {
      const start = i++;
      while (/[01]/.test(text[i] ?? '')) i++;
      push('number', start, i);
      continue;
    }
    if (/[0-9]/.test(c)) {
      const start = i;
      while (/[0-9]/.test(text[i] ?? '')) i++;
      if (text[i] === '.' && /[0-9]/.test(text[i + 1] ?? '')) {
        i++;
        while (/[0-9]/.test(text[i] ?? '')) i++;
      }
      push('number', start, i);
      continue;
    }
    // Directives: `.name` where a value cannot precede (else it is member access / suffix)
    if (c === '.' && /[A-Za-z]/.test(next) && !(glued && valueBefore(tokens))) {
      const start = i++;
      while (isIdent(text[i] ?? '')) i++;
      push('directive', start, i);
      continue;
    }
    // Preprocessor: `#name` at the start of a statement
    if (c === '#' && /[A-Za-z]/.test(next) && atStatementStart) {
      const start = i++;
      while (isIdent(text[i] ?? '')) i++;
      push('preproc', start, i);
      continue;
    }
    if (isIdentStart(c) && c !== '@') {
      const start = i;
      while (isIdent(text[i] ?? '')) i++;
      push('ident', start, i);
      continue;
    }
    const three = text.slice(i, i + 3);
    const two = text.slice(i, i + 2);
    const len = PUNCT3.includes(three) ? 3 : PUNCT2.includes(two) ? 2 : 1;
    if (c === '(') parens++;
    else if (c === ')' && parens > 0) parens--;
    push('punct', i, i + len);
    i += len;
  }
  tokens.push({ kind: 'eof', text: '', line, col: i - lineStart, offset: i, glued: false });
  return tokens;
}

/** Whether the previous token ends a value (so `.x` is member access, `%` is modulo). */
function valueBefore(tokens: readonly Token[]): boolean {
  const t = tokens[tokens.length - 1];
  if (!t) return false;
  return (
    t.kind === 'ident' ||
    t.kind === 'number' ||
    t.kind === 'string' ||
    t.kind === 'char' ||
    (t.kind === 'punct' && (t.text === ')' || t.text === ']'))
  );
}
