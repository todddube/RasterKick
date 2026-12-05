/**
 * JSON shapes the RasterKick agent tools return (spec/04-ai-agents.md §3). Produced by both the
 * VS Code bridge and the headless MCP fallback, so agents see the same structure either way.
 * Paths are absolute: agents work across directories, and relative paths are ambiguous there.
 */
import type { AsmInfoProblem } from '../kickass/asminfo';
import type { BuildResult } from '../kickass/build';
import type { Project } from '../project/project';

export interface ProblemReport {
  readonly severity: 'error' | 'warning';
  readonly file: string | null;
  /** 1-based, inclusive range as Kick Assembler reports it. */
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly message: string;
}

export interface BuildReport {
  readonly ok: boolean;
  readonly main: string;
  readonly durationMs: number;
  readonly problems: readonly ProblemReport[];
  readonly prg: string | null;
  readonly dbg: string | null;
  readonly vs: string | null;
  readonly sizeBytes: number;
  readonly memoryMap: readonly { segment: string; start: string; end: string; name: string }[];
  /** `.print` output and other assembler messages. */
  readonly messages: readonly string[];
  readonly command: readonly string[];
}

export function problemReport(p: AsmInfoProblem): ProblemReport {
  return {
    severity: p.severity,
    file: p.file ?? null,
    line: p.line1,
    column: p.col1,
    endLine: p.line2,
    endColumn: p.col2,
    message: p.message,
  };
}

const hex = (n: number): string => `$${n.toString(16).padStart(4, '0')}`;

export function buildReport(main: string, r: BuildResult): BuildReport {
  return {
    ok: r.ok,
    main,
    durationMs: r.durationMs,
    problems: r.problems.map(problemReport),
    prg: r.prg ?? null,
    dbg: r.dbg ?? null,
    vs: r.vs ?? null,
    sizeBytes: r.memoryMap.reduce((n, b) => n + (b.end - b.start + 1), 0),
    memoryMap: r.memoryMap.map((b) => ({
      segment: b.segment,
      start: hex(b.start),
      end: hex(b.end),
      name: b.name,
    })),
    messages: r.messages,
    command: r.command,
  };
}

export interface ProjectReport {
  readonly dir: string;
  readonly main: string;
  readonly mainReason: Project['mainReason'];
  readonly ambiguous: boolean;
  readonly projectFile: string | null;
  readonly outDir: string;
  readonly video: 'ntsc' | 'pal';
  readonly runTarget: string;
  readonly tools: Readonly<Record<string, { path: string; source: string } | null>>;
  /** Where the answer came from: the live VS Code window or the headless fallback. */
  readonly via: 'vscode' | 'headless';
}
