/**
 * Language features over a `Program` (spec C4–C6). No LSP connection here: every function
 * takes plain data and returns LSP types, so it is unit-tested directly.
 */
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  AUTOINCLUDE_MACROS,
  DIRECTIVE_NAMES,
  hardwareRegister,
  KEYWORDS,
  memoryArea,
  MNEMONIC_INFO,
  MNEMONICS,
  MODE_SYNTAX,
  opcodesOf,
  planRename,
  PREPROCESSOR,
  resolveImport,
  type Catalog,
  type Located,
  type Program,
  type Range,
  type Scope,
  type SymbolDef,
  type SymbolKind,
  type Token,
} from '@rasterkick/core';
import {
  CompletionItemKind,
  DocumentHighlightKind,
  InsertTextFormat,
  MarkupKind,
  SymbolKind as LspSymbolKind,
  type CompletionItem,
  type DocumentHighlight,
  type DocumentSymbol,
  type Hover,
  type Location,
  type Position,
  type SignatureHelp,
  type SymbolInformation,
  type WorkspaceEdit,
} from 'vscode-languageserver';

export const uriOf = (path: string): string => pathToFileURL(path).href;

export interface FeatureContext {
  readonly catalog: Catalog;
  /** Assembled address of a label, from the project's last .dbg (hover shows it). */
  readonly labelAddress?: (name: string) => number | undefined;
  /** For resolving `#import` targets in go-to-definition. */
  readonly libdirs?: readonly string[];
  readonly exists?: (path: string) => boolean;
}

const hex = (n: number, width: number): string => n.toString(16).toUpperCase().padStart(width, '0');

// ── navigation ──────────────────────────────────────────────────────────────────────────

export function definition(program: Program, path: string, p: Position, ctx: FeatureContext): Location[] {
  const hit = program.at(path, p);
  if (hit?.kind === 'import') {
    const target = resolveImport(path, hit.imp, ctx.libdirs ?? [], ctx.exists ?? ((f) => program.has(f)));
    return target ? [{ uri: uriOf(target), range: zero }] : [];
  }
  const def = program.definitionAt(path, p);
  return def ? [{ uri: uriOf(def.file), range: def.item.range }] : [];
}

const zero: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

export function references(
  program: Program,
  path: string,
  p: Position,
  includeDeclaration: boolean,
): Location[] {
  const def = program.definitionAt(path, p);
  if (!def) return [];
  return program.references(def, includeDeclaration).map((r) => ({ uri: uriOf(r.file), range: r.item }));
}

export function highlights(program: Program, path: string, p: Position): DocumentHighlight[] {
  const def = program.definitionAt(path, p);
  if (!def) return [];
  return program
    .references(def, true)
    .filter((r) => r.file === path)
    .map((r) => ({
      range: r.item,
      kind: r.item === def.item.range ? DocumentHighlightKind.Write : DocumentHighlightKind.Read,
    }));
}

export function prepareRename(
  program: Program,
  path: string,
  p: Position,
): { range: Range; placeholder: string } | string {
  const hit = program.at(path, p);
  const def = program.definitionAt(path, p);
  if (!hit || !def) return 'Nothing to rename here.';
  if (def.item.kind === 'multilabel') return 'Multi-labels (!name:) cannot be renamed.';
  const range =
    hit.kind === 'def' ? hit.def.range : hit.kind === 'ref' ? hit.ref.ranges[hit.segment]! : def.item.range;
  return { range, placeholder: def.item.name };
}

export function rename(program: Program, path: string, p: Position, newName: string): WorkspaceEdit | string {
  const def = program.definitionAt(path, p);
  if (!def) return 'Nothing to rename here.';
  const plan = planRename(program, def, newName);
  if (plan.error) return plan.error;
  const changes: Record<string, { range: Range; newText: string }[]> = {};
  for (const e of plan.edits) (changes[uriOf(e.file)] ??= []).push({ range: e.item, newText: newName });
  return { changes };
}

// ── outline ─────────────────────────────────────────────────────────────────────────────

const LSP_KIND: Record<SymbolKind, LspSymbolKind> = {
  label: LspSymbolKind.Function,
  labelDirective: LspSymbolKind.Constant,
  const: LspSymbolKind.Constant,
  var: LspSymbolKind.Variable,
  macro: LspSymbolKind.Method,
  function: LspSymbolKind.Function,
  pseudocommand: LspSymbolKind.Operator,
  namespace: LspSymbolKind.Namespace,
  enumValue: LspSymbolKind.EnumMember,
  struct: LspSymbolKind.Struct,
  segment: LspSymbolKind.Module,
  parameter: LspSymbolKind.TypeParameter,
  define: LspSymbolKind.Key,
  multilabel: LspSymbolKind.Null,
};

const KIND_LABEL: Record<SymbolKind, string> = {
  label: 'label',
  labelDirective: '.label',
  const: '.const',
  var: '.var',
  macro: '.macro',
  function: '.function',
  pseudocommand: '.pseudocommand',
  namespace: '.namespace',
  enumValue: '.enum value',
  struct: '.struct',
  segment: '.segment',
  parameter: 'parameter',
  define: '#define',
  multilabel: 'multi-label',
};

/** The outline: symbols nested under the label / macro / namespace that owns their scope. */
export function documentSymbols(program: Program, path: string): DocumentSymbol[] {
  const f = program.file(path);
  if (!f) return [];
  const shown = f.symbols.filter((s) => s.kind !== 'parameter' && s.kind !== 'multilabel');
  const scopeById = new Map<number, Scope>(f.scopes.map((s) => [s.id, s]));
  // Symbols in anonymous blocks (.if / .for / {}) are listed under the nearest named parent.
  const ownerScope = (scope: number): number => {
    let s: number | undefined = scope;
    while (s !== undefined && s !== 0) {
      if (shown.some((d) => d.owns === s)) return s;
      s = scopeById.get(s)?.parent;
    }
    return 0;
  };
  const children = new Map<number, SymbolDef[]>();
  for (const s of shown) {
    const key = ownerScope(s.scope);
    children.set(key, [...(children.get(key) ?? []), s]);
  }
  const build = (s: SymbolDef): DocumentSymbol => {
    const owned = s.owns !== undefined ? scopeById.get(s.owns) : undefined;
    const range = owned ? { start: s.range.start, end: owned.range.end } : s.range;
    const kids = s.owns !== undefined ? (children.get(s.owns) ?? []).map(build) : [];
    return {
      name: s.name,
      detail: s.kind === 'label' ? s.detail : `${KIND_LABEL[s.kind]} ${s.detail}`.trim(),
      kind: LSP_KIND[s.kind],
      range,
      selectionRange: s.range,
      ...(kids.length ? { children: kids } : {}),
    };
  };
  return (children.get(0) ?? []).map(build);
}

export function workspaceSymbols(
  files: readonly { path: string; symbols: readonly SymbolDef[] }[],
  query: string,
): SymbolInformation[] {
  const q = query.toLowerCase();
  const out: SymbolInformation[] = [];
  for (const f of files) {
    for (const s of f.symbols) {
      if (s.kind === 'parameter' || s.kind === 'multilabel') continue;
      if (q && !s.name.toLowerCase().includes(q)) continue;
      out.push({
        name: s.name,
        kind: LSP_KIND[s.kind],
        location: { uri: uriOf(f.path), range: s.range },
        containerName: basename(f.path),
      });
      if (out.length >= 500) return out;
    }
  }
  return out;
}

// ── hover ───────────────────────────────────────────────────────────────────────────────

export function tokenAt(tokens: readonly Token[], p: Position): Token | undefined {
  return tokens.find(
    (t) =>
      t.kind !== 'newline' &&
      t.kind !== 'eof' &&
      t.line === p.line &&
      p.character >= t.col &&
      p.character <= t.col + t.text.length,
  );
}

/** Numeric value of a literal or a simple constant detail (`= $d020`). */
export function numberValue(text: string): number | undefined {
  const t = text.replace(/^=\s*/, '').trim();
  let m = /^\$([0-9a-f]+)$/i.exec(t);
  if (m) return parseInt(m[1]!, 16);
  m = /^%([01]+)$/.exec(t);
  if (m) return parseInt(m[1]!, 2);
  m = /^(\d+)$/.exec(t);
  if (m) return Number(m[1]);
  return undefined;
}

function numberLines(n: number): string[] {
  const lines = [
    `\`${n}\` · \`$${hex(n, n > 0xff ? 4 : 2)}\` · \`%${n.toString(2).padStart(n > 0xff ? 16 : 8, '0')}\``,
  ];
  if (n <= 0xffff) {
    const reg = hardwareRegister(n);
    if (reg) lines.push(`**${reg.chip} ${reg.name}** ($${hex(reg.address, 4)}): ${reg.text}`);
    else {
      const area = memoryArea(n);
      if (area && n >= 0x100) lines.push(area);
    }
  }
  return lines;
}

function mnemonicHover(m: string): string {
  const info = MNEMONIC_INFO[m.toUpperCase()];
  const ops = opcodesOf(m);
  const rows = ops.map(({ code, op, timing }) => {
    const cyc = timing.cycles
      ? `${timing.cycles}${timing.pageCross ? (op.mode === 'rel' ? '+1/+2' : '+1') : ''}`
      : '—';
    return `| \`${m.toLowerCase()} ${MODE_SYNTAX[op.mode]}\` | $${hex(code, 2)} | ${op.length} | ${cyc} |`;
  });
  const parts = [`**${m.toUpperCase()}**: ${info?.text ?? ''}`];
  if (info) parts.push(`Flags: ${info.flags ? `\`${info.flags}\`` : 'none'}`);
  if (rows.length)
    parts.push(['| Syntax | Opcode | Bytes | Cycles |', '| --- | --- | --- | --- |', ...rows].join('\n'));
  if (ops.some((o) => o.timing.pageCross))
    parts.push('+1: one more cycle when indexing crosses a page; branches +1 when taken, +2 across a page.');
  return parts.join('\n\n');
}

function symbolHover(def: Located<SymbolDef>, path: string, ctx: FeatureContext): string {
  const s = def.item;
  const head =
    s.kind === 'macro' || s.kind === 'function'
      ? `${KIND_LABEL[s.kind]} ${s.name}(${(s.params ?? []).join(', ')})`
      : s.kind === 'pseudocommand'
        ? `.pseudocommand ${s.name} ${(s.params ?? []).join(' : ')}`
        : s.kind === 'label'
          ? `${s.name}:`
          : `${KIND_LABEL[s.kind]} ${s.name} ${s.detail}`.trim();
  const parts = ['```kickass\n' + head + '\n```'];
  if (s.doc) parts.push(s.doc);
  const address = s.kind === 'label' || s.kind === 'labelDirective' ? ctx.labelAddress?.(s.name) : undefined;
  if (address !== undefined) parts.push(`Assembled at **$${hex(address, 4)}** (last build)`);
  const value = numberValue(s.detail);
  if (value !== undefined) parts.push(numberLines(value).join('  \n'));
  if (def.file !== path) parts.push(`Defined in \`${basename(def.file)}\`, line ${s.range.start.line + 1}`);
  return parts.join('\n\n');
}

export function hover(program: Program, path: string, p: Position, ctx: FeatureContext): Hover | null {
  const f = program.file(path);
  if (!f) return null;
  const t = tokenAt(f.tokens, p);
  if (!t) return null;
  const range: Range = {
    start: { line: t.line, character: t.col },
    end: { line: t.line, character: t.col + t.text.length },
  };
  const md = (value: string): Hover => ({ contents: { kind: MarkupKind.Markdown, value }, range });

  if (t.kind === 'number') {
    const n = numberValue(t.text);
    return n === undefined ? null : md(numberLines(n).join('  \n'));
  }
  if (t.kind === 'directive') {
    const d = ctx.catalog.directives.find((x) => x.name.toLowerCase() === t.text.toLowerCase());
    return d ? md(`**${d.name}**: ${d.description}\n\n\`\`\`kickass\n${d.example}\n\`\`\``) : null;
  }
  if (t.kind !== 'ident') return null;

  const def = program.definitionAt(path, p);
  if (def) return md(symbolHover(def, path, ctx));
  if (MNEMONICS.has(t.text.toLowerCase()) && opcodesOf(t.text).length) return md(mnemonicHover(t.text));
  const fn = ctx.catalog.functions.find((x) => x.name === t.text);
  if (fn)
    return md(
      `**${fn.name}**(${fn.arity} argument${fn.arity === 1 ? '' : 's'}): Kick Assembler built-in (${fn.library})`,
    );
  const c = ctx.catalog.constants.find((x) => x.name === t.text);
  if (c) return md(`**${c.name}**: Kick Assembler built-in constant (${c.library})`);
  const macro = AUTOINCLUDE_MACROS.find((m) => m.name === t.text);
  if (macro)
    return md(`\`\`\`kickass\n.macro ${macro.name}(${macro.params.join(', ')})\n\`\`\`\n\n${macro.text}`);
  return null;
}

// ── completion ──────────────────────────────────────────────────────────────────────────

const COMPLETION_KIND: Record<SymbolKind, CompletionItemKind> = {
  label: CompletionItemKind.Reference,
  labelDirective: CompletionItemKind.Constant,
  const: CompletionItemKind.Constant,
  var: CompletionItemKind.Variable,
  macro: CompletionItemKind.Method,
  function: CompletionItemKind.Function,
  pseudocommand: CompletionItemKind.Operator,
  namespace: CompletionItemKind.Module,
  enumValue: CompletionItemKind.EnumMember,
  struct: CompletionItemKind.Struct,
  segment: CompletionItemKind.Module,
  parameter: CompletionItemKind.TypeParameter,
  define: CompletionItemKind.Constant,
  multilabel: CompletionItemKind.Reference,
};

function symbolItem(def: Located<SymbolDef>, path: string): CompletionItem {
  const s = def.item;
  const callable = (s.kind === 'macro' || s.kind === 'function') && s.params;
  return {
    label: s.name,
    kind: COMPLETION_KIND[s.kind],
    detail: `${KIND_LABEL[s.kind]}${s.detail && s.kind !== 'label' ? ` ${s.detail}` : ''}${def.file !== path ? ` · ${basename(def.file)}` : ''}`,
    ...(s.doc ? { documentation: s.doc } : {}),
    ...(callable
      ? {
          insertText: `${s.name}(${(s.params ?? []).map((p, i) => `\${${i + 1}:${p}}`).join(', ')})`,
          insertTextFormat: InsertTextFormat.Snippet,
        }
      : {}),
    // Local scopes first, then this file, then imports.
    sortText: `${s.scope === 0 ? (def.file === path ? '1' : '2') : '0'}${s.name}`,
  };
}

/** `lineText` is the line up to the cursor. */
export function completions(
  program: Program,
  path: string,
  p: Position,
  lineText: string,
  ctx: FeatureContext,
): CompletionItem[] {
  // `#imp…` at the start of a line
  if (/^\s*#\w*$/.test(lineText)) {
    return PREPROCESSOR.map((d) => ({ label: d, kind: CompletionItemKind.Keyword }));
  }
  // `.byt…` directive: at statement start (or after a label)
  if (/(?:^|[:{}]\s*|^\s*)\.\w*$/.test(lineText) && !/[\w)\]]\.\w*$/.test(lineText)) {
    const fromCatalog = ctx.catalog.directives.filter((d) => d.name.startsWith('.'));
    const items = fromCatalog.length
      ? fromCatalog.map((d) => ({
          label: d.name,
          kind: CompletionItemKind.Keyword,
          detail: d.example,
          documentation: d.description,
        }))
      : DIRECTIVE_NAMES.map((d) => ({ label: d, kind: CompletionItemKind.Keyword }));
    // The `.` is already typed: replace from it.
    const start = lineText.lastIndexOf('.');
    return items.map((i) => ({
      ...i,
      textEdit: { range: { start: { line: p.line, character: start }, end: p }, newText: i.label },
      filterText: i.label,
    }));
  }
  // `outer.` member access
  const member = /([A-Za-z_][\w]*(?:\.[A-Za-z_]\w*)*)\.(\w*)$/.exec(lineText);
  if (member) {
    const chain = member[1]!.split('.');
    let def = program.lookup(path, program.scopeAt(path, p), chain[0]!);
    for (const seg of chain.slice(1)) {
      const next: SymbolDef | undefined = def
        ? program.membersOf(def).find((s) => s.name === seg)
        : undefined;
      def = next && def ? { file: def.file, item: next } : undefined;
    }
    if (!def) return [];
    return program.membersOf(def).map((s) => symbolItem({ file: def!.file, item: s }, path));
  }

  const items: CompletionItem[] = program.visibleAt(path, p).map((d) => symbolItem(d, path));
  // Still typing the first word of a statement (optionally after `label:`)?
  const atStatementStart = /^(\S+:\s*)?\S*$/.test(lineText.trimStart());
  if (atStatementStart) {
    for (const m of [...MNEMONICS].sort()) {
      const info = MNEMONIC_INFO[m.toUpperCase()];
      if (!info) continue;
      items.push({ label: m, kind: CompletionItemKind.Keyword, detail: info.text, sortText: `3${m}` });
    }
    for (const m of AUTOINCLUDE_MACROS) {
      items.push({
        label: m.name,
        kind: CompletionItemKind.Method,
        detail: m.text,
        insertText: `${m.name}(\${1:${m.params[0]}})`,
        insertTextFormat: InsertTextFormat.Snippet,
        sortText: `4${m.name}`,
      });
    }
  } else {
    for (const c of ctx.catalog.constants) {
      items.push({
        label: c.name,
        kind: CompletionItemKind.Constant,
        detail: `${c.library} constant`,
        sortText: `5${c.name}`,
      });
    }
    for (const fn of ctx.catalog.functions) {
      items.push({
        label: fn.name,
        kind: CompletionItemKind.Function,
        detail: `${fn.library} function, ${fn.arity} argument${fn.arity === 1 ? '' : 's'}`,
        sortText: `5${fn.name}`,
      });
    }
    for (const k of KEYWORDS) items.push({ label: k, kind: CompletionItemKind.Keyword, sortText: `6${k}` });
  }
  return items;
}

// ── signature help ──────────────────────────────────────────────────────────────────────

/** Macro / function parameter hints inside `name(…|…)`. */
export function signatureHelp(
  program: Program,
  path: string,
  p: Position,
  lineText: string,
  ctx: FeatureContext,
): SignatureHelp | null {
  let depth = 0;
  let commas = 0;
  for (let i = lineText.length - 1; i >= 0; i--) {
    const c = lineText[i]!;
    if (c === ')') depth++;
    else if (c === ',' && depth === 0) commas++;
    else if (c === '(') {
      if (depth > 0) {
        depth--;
        continue;
      }
      const name = /([A-Za-z_][\w.]*)\s*$/.exec(lineText.slice(0, i))?.[1];
      if (!name) return null;
      const chain = name.split('.');
      const def = program.lookup(path, program.scopeAt(path, p), chain[chain.length - 1]!);
      let label: string | undefined;
      let params: string[] = [];
      let doc: string | undefined;
      if (def && (def.item.kind === 'macro' || def.item.kind === 'function')) {
        params = [...(def.item.params ?? [])];
        label = `${def.item.name}(${params.join(', ')})`;
        doc = def.item.doc;
      } else {
        const macro = AUTOINCLUDE_MACROS.find((m) => m.name === name);
        const fn = ctx.catalog.functions.find((f) => f.name === name);
        if (macro) {
          params = macro.params;
          label = `${macro.name}(${params.join(', ')})`;
          doc = macro.text;
        } else if (fn) {
          params = Array.from({ length: fn.arity }, (_, k) => `arg${k + 1}`);
          label = `${fn.name}(${params.join(', ')})`;
        }
      }
      if (!label) return null;
      return {
        signatures: [
          { label, parameters: params.map((x) => ({ label: x })), ...(doc ? { documentation: doc } : {}) },
        ],
        activeSignature: 0,
        activeParameter: Math.min(commas, Math.max(0, params.length - 1)),
      };
    }
  }
  return null;
}
