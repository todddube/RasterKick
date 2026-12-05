/**
 * Parser for Kick Assembler's `-asminfo` output (research/03 §2), as printed between
 * `### ASMINFO START ###` / `### ASMINFO END ###` with `-asminfotostdout`, or as the whole
 * content of an `-asminfofile`.
 *
 * Sections are `[name]` headers followed by `;`-separated rows. Row formats used here:
 *   [errors]  Error;l1,c1,l2,c2,fileIdx;message      (severity is "Error" or "Warning")
 *   [files]   idx;path                                (path may itself contain ';')
 */

export type AsmInfoSeverity = 'error' | 'warning';

export interface AsmInfoProblem {
  readonly severity: AsmInfoSeverity;
  /** Absolute path (or `KickAss.jar:/...`), resolved through [files]; undefined if unknown. */
  readonly file: string | undefined;
  readonly line1: number;
  readonly col1: number;
  readonly line2: number;
  readonly col2: number;
  readonly message: string;
}

export interface AsmInfo {
  readonly sections: ReadonlyMap<string, readonly string[]>;
  readonly files: ReadonlyMap<number, string>;
  readonly problems: readonly AsmInfoProblem[];
  /** Value of [version], if requested. */
  readonly version: string | undefined;
}

const START = '### ASMINFO START ###';
const END = '### ASMINFO END ###';

/** Extracts the asminfo block from mixed stdout; returns undefined when there is none. */
export function extractAsmInfoBlock(stdout: string): string | undefined {
  const start = stdout.indexOf(START);
  if (start < 0) return undefined;
  const end = stdout.indexOf(END, start);
  return stdout.slice(start + START.length, end < 0 ? undefined : end);
}

export function parseAsmInfo(text: string): AsmInfo {
  const sections = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const header = /^\[([A-Za-z]+)\]$/.exec(line);
    if (header?.[1]) {
      current = [];
      sections.set(header[1].toLowerCase(), current);
      continue;
    }
    current?.push(line);
  }

  const files = new Map<number, string>();
  for (const row of sections.get('files') ?? []) {
    const semi = row.indexOf(';');
    if (semi < 0) continue;
    const idx = Number.parseInt(row.slice(0, semi), 10);
    if (!Number.isNaN(idx)) files.set(idx, row.slice(semi + 1));
  }

  const problems: AsmInfoProblem[] = [];
  for (const row of sections.get('errors') ?? []) {
    const first = row.indexOf(';');
    const second = first < 0 ? -1 : row.indexOf(';', first + 1);
    if (first < 0 || second < 0) continue;
    const kind = row.slice(0, first).toLowerCase();
    const [l1, c1, l2, c2, fileIdx] = row
      .slice(first + 1, second)
      .split(',')
      .map((n) => Number.parseInt(n, 10));
    problems.push({
      severity: kind.startsWith('warn') ? 'warning' : 'error',
      file: fileIdx === undefined || Number.isNaN(fileIdx) ? undefined : files.get(fileIdx),
      line1: l1 ?? 1,
      col1: c1 ?? 1,
      line2: l2 ?? l1 ?? 1,
      col2: c2 ?? c1 ?? 1,
      message: row.slice(second + 1),
    });
  }

  return { sections, files, problems, version: sections.get('version')?.[0] };
}
