/**
 * Parser for Kick Assembler's `-debugdump` output (`<name>.dbg`, the C64Debugger XML format).
 *
 * The file is RasterKick's single source map: address ranges ↔ source file/line/column,
 * labels, and the `.break` / `.watch` directives. Format and quirks are documented in
 * research/03-technical-feasibility.md §2. In short:
 *  - Label rows have 8 columns (SEG,ADDR,NAME,FILE_IDX,L1,C1,L2,C2) although the header
 *    declares 10; rows are parsed by position and both shapes are accepted.
 *  - File indices are not stable between builds, so they are always resolved through
 *    <Sources> of the same file.
 *  - Lines and columns are 1-based.
 */

/** A source file referenced by the debug info. */
export interface DbgSource {
  readonly index: number;
  /** Absolute path, or `KickAss.jar:/include/...` for files inside the jar. */
  readonly path: string;
  /** True when the file lives inside KickAss.jar (e.g. autoinclude.asm). */
  readonly inJar: boolean;
}

/** A source span: 1-based lines and columns. */
export interface DbgSpan {
  readonly source: DbgSource;
  readonly line1: number;
  readonly col1: number;
  readonly line2: number;
  readonly col2: number;
}

/** One assembled statement: an inclusive address range and where it came from. */
export interface DbgRange extends DbgSpan {
  readonly start: number;
  readonly end: number;
  readonly segment: string;
  readonly block: string;
}

export interface DbgBlock {
  readonly name: string;
  readonly ranges: readonly DbgRange[];
}

export interface DbgSegment {
  readonly name: string;
  /** `dest` attribute from `.segmentdef`, e.g. `DISKDRIVE` for 1541 code; empty for the C64. */
  readonly dest: string;
  readonly blocks: readonly DbgBlock[];
}

export interface DbgLabel {
  readonly segment: string;
  readonly address: number;
  readonly name: string;
  /** Undefined when the file index is not listed in <Sources>. */
  readonly span: DbgSpan | undefined;
}

export interface DbgBreakpoint {
  readonly segment: string;
  readonly address: number;
  readonly argument: string;
}

export interface DbgWatchpoint {
  readonly segment: string;
  readonly address1: number;
  readonly address2: number | undefined;
  readonly argument: string;
}

export interface DebugInfo {
  readonly version: string;
  readonly sources: readonly DbgSource[];
  readonly segments: readonly DbgSegment[];
  readonly labels: readonly DbgLabel[];
  readonly breakpoints: readonly DbgBreakpoint[];
  readonly watchpoints: readonly DbgWatchpoint[];
}

/** Raised when the input is not a Kick Assembler debug dump. */
export class DebugDumpParseError extends Error {
  override readonly name = 'DebugDumpParseError';
}

const JAR_PREFIX = 'KickAss.jar:';

/** Parses `$080e`, `0x080e` or decimal into a number; throws on garbage. */
export function parseAddress(text: string): number {
  const t = text.trim();
  let value: number;
  if (t.startsWith('$')) value = Number.parseInt(t.slice(1), 16);
  else if (/^0x/i.test(t)) value = Number.parseInt(t.slice(2), 16);
  else value = Number.parseInt(t, 10);
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new DebugDumpParseError(`Invalid address: "${text}"`);
  }
  return value;
}

function toInt(text: string | undefined, what: string): number {
  const value = Number.parseInt((text ?? '').trim(), 10);
  if (Number.isNaN(value)) throw new DebugDumpParseError(`Invalid ${what}: "${text ?? ''}"`);
  return value;
}

function attr(tag: string, name: string): string {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m?.[1] ?? '';
}

/** Non-empty, trimmed lines between an opening tag and its closing tag. */
function rows(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

function section(xml: string, tag: string): string | undefined {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m?.[1];
}

/**
 * Parses the text of a `.dbg` file.
 * @throws DebugDumpParseError when the root element is missing or a row is malformed.
 */
export function parseDebugDump(xml: string): DebugInfo {
  const root = /<C64debugger\b([^>]*)>/.exec(xml);
  if (!root) throw new DebugDumpParseError('Not a Kick Assembler debug dump: <C64debugger> missing');
  const version = attr(root[0], 'version');

  // Sources: "INDEX,FILE"; split on the first comma only, paths may contain commas.
  const sources: DbgSource[] = [];
  const byIndex = new Map<number, DbgSource>();
  for (const row of rows(section(xml, 'Sources') ?? '')) {
    const comma = row.indexOf(',');
    if (comma < 0) throw new DebugDumpParseError(`Malformed source row: "${row}"`);
    const index = toInt(row.slice(0, comma), 'source index');
    const path = row.slice(comma + 1);
    const source: DbgSource = { index, path, inJar: path.startsWith(JAR_PREFIX) };
    sources.push(source);
    byIndex.set(index, source);
  }

  const resolve = (idx: string | undefined): DbgSource | undefined => byIndex.get(toInt(idx, 'file index'));

  const span = (
    fileIdx: string | undefined,
    l1: string | undefined,
    c1: string | undefined,
    l2: string | undefined,
    c2: string | undefined,
  ): DbgSpan | undefined => {
    const source = resolve(fileIdx);
    if (!source) return undefined;
    return {
      source,
      line1: toInt(l1, 'line'),
      col1: toInt(c1, 'column'),
      line2: toInt(l2, 'line'),
      col2: toInt(c2, 'column'),
    };
  };

  // Segments → Blocks → "START,END,FILE_IDX,LINE1,COL1,LINE2,COL2"
  const segments: DbgSegment[] = [];
  const segRe = /<Segment\b([^>]*)>([\s\S]*?)<\/Segment>/g;
  for (const seg of xml.matchAll(segRe)) {
    const segTag = seg[1] ?? '';
    const segName = attr(segTag, 'name');
    const blocks: DbgBlock[] = [];
    const blockRe = /<Block\b([^>]*)>([\s\S]*?)<\/Block>/g;
    for (const blk of (seg[2] ?? '').matchAll(blockRe)) {
      const blockName = attr(blk[1] ?? '', 'name');
      const ranges: DbgRange[] = [];
      for (const row of rows(blk[2] ?? '')) {
        const [start, end, fileIdx, l1, c1, l2, c2] = row.split(',');
        const s = span(fileIdx, l1, c1, l2, c2);
        if (!s) continue; // unknown file index: skip rather than fail the whole map
        ranges.push({
          ...s,
          start: parseAddress(start ?? ''),
          end: parseAddress(end ?? ''),
          segment: segName,
          block: blockName,
        });
      }
      blocks.push({ name: blockName, ranges });
    }
    segments.push({ name: segName, dest: attr(segTag, 'dest'), blocks });
  }

  // Labels: 8 columns in practice, 10 per the header. Accept both.
  const labels: DbgLabel[] = [];
  for (const row of rows(section(xml, 'Labels') ?? '')) {
    const p = row.split(',');
    if (p.length < 8) throw new DebugDumpParseError(`Malformed label row: "${row}"`);
    const offset = p.length >= 10 ? 2 : 0; // skip START,END when present
    labels.push({
      segment: p[0] ?? '',
      address: parseAddress(p[1] ?? ''),
      name: p[2] ?? '',
      span: span(p[3 + offset], p[4 + offset], p[5 + offset], p[6 + offset], p[7 + offset]),
    });
  }

  const breakpoints: DbgBreakpoint[] = rows(section(xml, 'Breakpoints') ?? '').map((row) => {
    const [segment, address, ...rest] = row.split(',');
    return { segment: segment ?? '', address: parseAddress(address ?? ''), argument: rest.join(',') };
  });

  const watchpoints: DbgWatchpoint[] = rows(section(xml, 'Watchpoints') ?? '').map((row) => {
    const [segment, a1, a2, ...rest] = row.split(',');
    return {
      segment: segment ?? '',
      address1: parseAddress(a1 ?? ''),
      address2: a2 && a2.trim() !== '' ? parseAddress(a2) : undefined,
      argument: rest.join(','),
    };
  });

  return { version, sources, segments, labels, breakpoints, watchpoints };
}

/**
 * Address ↔ source lookups over a parsed debug dump.
 * Built once per build; both directions are O(log n) / O(1) after construction.
 */
export class SourceMap {
  private readonly ranges: DbgRange[];
  private readonly byFileLine = new Map<string, DbgRange[]>();

  constructor(readonly info: DebugInfo) {
    this.ranges = info.segments
      .flatMap((s) => s.blocks.flatMap((b) => b.ranges))
      .sort((a, b) => a.start - b.start);
    for (const r of this.ranges) {
      const key = `${r.source.path}\u0000${r.line1}`;
      const list = this.byFileLine.get(key);
      if (list) list.push(r);
      else this.byFileLine.set(key, [r]);
    }
  }

  /**
   * The statement covering `address`, optionally restricted to one segment
   * (C64 code and 1541 drive code can share addresses).
   */
  findByAddress(address: number, segment?: string): DbgRange | undefined {
    let lo = 0;
    let hi = this.ranges.length - 1;
    // Find the last range with start <= address, then scan back for overlaps/segment match.
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((this.ranges[mid]?.start ?? 0) <= address) lo = mid + 1;
      else hi = mid - 1;
    }
    for (let i = hi; i >= 0; i--) {
      const r = this.ranges[i];
      if (!r) break;
      if (address <= r.end && (segment === undefined || r.segment === segment)) return r;
    }
    return undefined;
  }

  /** Every assembled range that starts on `line` of `path` (a macro can expand to several). */
  findByLine(path: string, line: number): readonly DbgRange[] {
    return this.byFileLine.get(`${path}\u0000${line}`) ?? [];
  }

  /** Label lookup by name (first match; KickAss labels are scoped, so names can repeat). */
  label(name: string): DbgLabel | undefined {
    return this.info.labels.find((l) => l.name === name);
  }
}
