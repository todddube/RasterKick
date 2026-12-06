/**
 * Cross-file symbol resolution for a Kick Assembler program: the main file plus everything it
 * `#import`s (transitively). Imported files share the root scope, as KickAss assembles them
 * in place. Powers go-to-definition, references and rename (spec C4).
 */
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  parseKickAss,
  type ImportDirective,
  type MultiLabelRef,
  type ParsedFile,
  type Position,
  type Range,
  type Scope,
  type SymbolDef,
  type SymbolRef,
} from './parser';

/** Text of a file (an open editor buffer or the file on disk); undefined if missing. */
export type ReadFile = (path: string) => string | undefined;

export interface Located<T> {
  readonly file: string;
  readonly item: T;
}

export function contains(r: Range, p: Position): boolean {
  const afterStart = p.line > r.start.line || (p.line === r.start.line && p.character >= r.start.character);
  const beforeEnd = p.line < r.end.line || (p.line === r.end.line && p.character <= r.end.character);
  return afterStart && beforeEnd;
}

function before(a: Position, b: Position): boolean {
  return a.line < b.line || (a.line === b.line && a.character < b.character);
}

/** Parse cache keyed by path + content, shared by every program. */
export class ParseCache {
  private readonly cache = new Map<string, { text: string; parsed: ParsedFile }>();

  get(path: string, text: string): ParsedFile {
    const hit = this.cache.get(path);
    if (hit && hit.text === text) return hit.parsed;
    const parsed = parseKickAss(text);
    this.cache.set(path, { text, parsed });
    return parsed;
  }

  invalidate(path: string): void {
    this.cache.delete(path);
  }
}

/** Where `#import "x"` points: next to the importing file, else in a library directory. */
export function resolveImport(
  from: string,
  imp: ImportDirective,
  libdirs: readonly string[],
  exists: (path: string) => boolean,
): string | undefined {
  if (isAbsolute(imp.path)) return exists(imp.path) ? imp.path : undefined;
  for (const dir of [dirname(from), ...libdirs]) {
    const p = resolve(dir, imp.path);
    if (exists(p)) return p;
  }
  return undefined;
}

export class Program {
  /** Files in assembly order (main first). */
  readonly files: string[] = [];
  private readonly parsed = new Map<string, ParsedFile>();
  /** Imports that could not be found: file → directives. */
  readonly missingImports: Located<ImportDirective>[] = [];

  constructor(
    readonly main: string,
    read: ReadFile,
    cache: ParseCache,
    libdirs: readonly string[] = [],
  ) {
    const visit = (path: string): void => {
      if (this.parsed.has(path)) return;
      const text = read(path);
      if (text === undefined) return;
      const p = cache.get(path, text);
      this.parsed.set(path, p);
      this.files.push(path);
      for (const imp of p.imports) {
        const target = resolveImport(path, imp, libdirs, (f) => read(f) !== undefined);
        if (target) visit(target);
        else this.missingImports.push({ file: path, item: imp });
      }
    };
    visit(main);
  }

  has(path: string): boolean {
    return this.parsed.has(path);
  }

  file(path: string): ParsedFile | undefined {
    return this.parsed.get(path);
  }

  /** Where `#import "x"` in `from` leads. */
  importTarget(from: string, imp: ImportDirective): string | undefined {
    const dir = dirname(from);
    return this.files.find(
      (f) => f === resolve(dir, imp.path) || f.endsWith(`/${imp.path.replace(/^\.\//, '')}`),
    );
  }

  /** The innermost scope containing `p`. */
  scopeAt(path: string, p: Position): number {
    const f = this.parsed.get(path);
    if (!f) return 0;
    let best: Scope | undefined;
    for (const s of f.scopes) {
      if (s.id === 0 || !contains(s.range, p)) continue;
      // A brace scope starts at its `{`: the brace itself still belongs to the parent.
      if (!best || contains(best.range, s.range.start)) best = s;
    }
    return best?.id ?? 0;
  }

  private symbolsIn(path: string, scope: number, name: string): SymbolDef | undefined {
    return this.parsed
      .get(path)
      ?.symbols.find((s) => s.scope === scope && s.name === name && s.kind !== 'multilabel');
  }

  /** Looks `name` up from `scope` outwards; the root scope spans every file of the program. */
  lookup(path: string, scope: number, name: string): Located<SymbolDef> | undefined {
    const f = this.parsed.get(path);
    if (!f) return undefined;
    for (let s: number | undefined = scope; s !== undefined; s = f.scopes[s]?.parent) {
      if (s === 0) break;
      const hit = this.symbolsIn(path, s, name);
      if (hit) return { file: path, item: hit };
    }
    // Root: this file first (a local shadow wins), then the other files in order.
    const local = this.symbolsIn(path, 0, name);
    if (local) return { file: path, item: local };
    for (const other of this.files) {
      if (other === path) continue;
      const hit = this.symbolsIn(other, 0, name);
      if (hit) return { file: other, item: hit };
    }
    return undefined;
  }

  /** Resolves the first `upTo + 1` segments of a reference (`outer.inner`). */
  resolve(path: string, ref: SymbolRef, upTo = ref.path.length - 1): Located<SymbolDef> | undefined {
    let hit = this.lookup(path, ref.scope, ref.path[0]!);
    for (let k = 1; hit && k <= upTo; k++) {
      const owns = hit.item.owns;
      if (owns === undefined) return undefined; // a value's member (music.init): not a symbol
      const inner = this.symbolsIn(hit.file, owns, ref.path[k]!);
      hit = inner ? { file: hit.file, item: inner } : undefined;
    }
    return hit;
  }

  /** `!+`, `!-`, `!name++`: the multi-label it jumps to. */
  resolveMulti(path: string, ref: MultiLabelRef): Located<SymbolDef> | undefined {
    const f = this.parsed.get(path);
    if (!f) return undefined;
    const candidates = f.symbols.filter(
      (s) => s.kind === 'multilabel' && s.name === ref.name && s.scope === ref.scope,
    );
    if (ref.direction > 0) {
      const after = candidates.filter((s) => before(ref.range.start, s.range.start));
      const hit = after[ref.direction - 1];
      return hit && { file: path, item: hit };
    }
    const prior = candidates.filter((s) => before(s.range.start, ref.range.start));
    const hit = prior[prior.length + ref.direction];
    return hit && { file: path, item: hit };
  }

  /** The definition or reference segment under the cursor. */
  at(
    path: string,
    p: Position,
  ):
    | { kind: 'def'; def: SymbolDef }
    | { kind: 'ref'; ref: SymbolRef; segment: number }
    | { kind: 'multi'; ref: MultiLabelRef }
    | { kind: 'import'; imp: ImportDirective }
    | undefined {
    const f = this.parsed.get(path);
    if (!f) return undefined;
    for (const ref of f.refs) {
      const segment = ref.ranges.findIndex((r) => contains(r, p));
      if (segment >= 0) return { kind: 'ref', ref, segment };
    }
    const def = f.symbols.find((s) => contains(s.range, p));
    if (def) return { kind: 'def', def };
    const multi = f.multiRefs.find((m) => contains(m.range, p));
    if (multi) return { kind: 'multi', ref: multi };
    const imp = f.imports.find((i) => contains(i.range, p));
    if (imp) return { kind: 'import', imp };
    return undefined;
  }

  /** What the cursor points at, resolved to its definition. */
  definitionAt(path: string, p: Position): Located<SymbolDef> | undefined {
    const hit = this.at(path, p);
    if (!hit) return undefined;
    if (hit.kind === 'def') return { file: path, item: hit.def };
    if (hit.kind === 'ref') return this.resolve(path, hit.ref, hit.segment);
    if (hit.kind === 'multi') return this.resolveMulti(path, hit.ref);
    return undefined;
  }

  /** Every reference to `target` in the program (one range per occurrence). */
  references(target: Located<SymbolDef>, includeDeclaration: boolean): Located<Range>[] {
    const out: Located<Range>[] = [];
    if (includeDeclaration) out.push({ file: target.file, item: target.item.range });
    const same = (h: Located<SymbolDef> | undefined): boolean =>
      h?.file === target.file && h.item === target.item;
    for (const file of this.files) {
      const f = this.parsed.get(file)!;
      if (target.item.kind === 'multilabel') {
        if (file !== target.file) continue;
        for (const m of f.multiRefs) if (same(this.resolveMulti(file, m))) out.push({ file, item: m.range });
        continue;
      }
      for (const ref of f.refs) {
        ref.path.forEach((seg, k) => {
          if (seg === target.item.name && same(this.resolve(file, ref, k)))
            out.push({ file, item: ref.ranges[k]! });
        });
      }
    }
    return out;
  }

  /** Symbols visible at a position (for completion): innermost first, no duplicates. */
  visibleAt(path: string, p: Position): Located<SymbolDef>[] {
    const f = this.parsed.get(path);
    if (!f) return [];
    const seen = new Set<string>();
    const out: Located<SymbolDef>[] = [];
    const add = (file: string, s: SymbolDef): void => {
      if (s.kind === 'multilabel' || seen.has(s.name)) return;
      seen.add(s.name);
      out.push({ file, item: s });
    };
    for (
      let s: number | undefined = this.scopeAt(path, p);
      s !== undefined && s !== 0;
      s = f.scopes[s]?.parent
    ) {
      for (const sym of f.symbols) if (sym.scope === s) add(path, sym);
    }
    for (const file of [path, ...this.files.filter((x) => x !== path)]) {
      for (const sym of this.parsed.get(file)?.symbols ?? []) if (sym.scope === 0) add(file, sym);
    }
    return out;
  }

  /** Members of a scoped symbol (`outer.` → its inner labels). */
  membersOf(def: Located<SymbolDef>): SymbolDef[] {
    if (def.item.owns === undefined) return [];
    return (this.parsed.get(def.file)?.symbols ?? []).filter(
      (s) => s.scope === def.item.owns && s.kind !== 'multilabel',
    );
  }
}

export const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface RenameResult {
  readonly edits: Located<Range>[];
  readonly error?: string;
}

/** Scope-aware rename: refuses names that are invalid or already defined where the symbol lives. */
export function planRename(program: Program, target: Located<SymbolDef>, newName: string): RenameResult {
  if (!IDENTIFIER.test(newName))
    return { edits: [], error: `"${newName}" is not a valid Kick Assembler name.` };
  if (target.item.kind === 'multilabel')
    return { edits: [], error: 'Multi-labels (!name:) cannot be renamed here.' };
  const f = program.file(target.file);
  const clash =
    target.item.scope === 0
      ? program.lookup(target.file, 0, newName)
      : f?.symbols.find((s) => s.scope === target.item.scope && s.name === newName)
        ? {
            file: target.file,
            item: f.symbols.find((s) => s.scope === target.item.scope && s.name === newName)!,
          }
        : undefined;
  if (clash)
    return {
      edits: [],
      error: `"${newName}" is already defined (${clash.file}:${clash.item.range.start.line + 1}).`,
    };
  return { edits: program.references(target, true) };
}
