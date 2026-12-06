/**
 * RasterKick language server (stdio/IPC, started by the extension). Kick Assembler navigation,
 * rename, completion, hover and outline (spec C3–C6). Build errors are not reported here: the
 * extension's on-type check runs Kick Assembler itself, so there is one source of problems.
 */
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectProject,
  ParseCache,
  parseCatalog,
  parseDebugDump,
  Program,
  type Catalog,
} from '@rasterkick/core';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  createConnection,
  ProposedFeatures,
  ResponseError,
  TextDocuments,
  TextDocumentSyncKind,
  type InitializeParams,
  type Position,
} from 'vscode-languageserver/node';
import {
  completions,
  definition,
  documentSymbols,
  highlights,
  hover,
  prepareRename,
  references,
  rename,
  signatureHelp,
  workspaceSymbols,
  type FeatureContext,
} from './features';

/** Settings the extension sends (initializationOptions and `rasterkick/settings`). */
export interface ServerSettings {
  java?: string;
  kickassJar?: string;
  /** Extra library directories (rasterkick.kickass.libdirs), absolute. */
  libdirs?: string[];
  /** Where to cache the built-in catalog read from KickAss.jar. */
  cacheDir?: string;
}

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const cache = new ParseCache();
let settings: ServerSettings = {};
let workspaceFolders: string[] = [];
let catalog: Catalog = { constants: [], functions: [], directives: [] };

const pathOf = (uri: string): string => fileURLToPath(uri);

/** Open documents by file path (URIs differ in drive-letter case and escaping on Windows). */
const openByPath = new Map<string, string>();
const key = (path: string): string => (process.platform === 'win32' ? path.toLowerCase() : path);

function read(path: string): string | undefined {
  const uri = openByPath.get(key(path));
  const doc = uri ? documents.get(uri) : undefined;
  if (doc) return doc.getText();
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

interface ProjectContext {
  program: Program;
  libdirs: string[];
  dbg?: string;
}

/** The program a file belongs to: its project's main file and imports (else the file alone). */
function projectFor(path: string): ProjectContext {
  const project = detectProject(path, {});
  const libdirs = [
    ...(project.config?.libdirs ?? []).map((d) => resolve(project.dir, d)),
    ...(settings.libdirs ?? []),
  ];
  let program = new Program(project.main, read, cache, libdirs);
  if (!program.has(path)) program = new Program(path, read, cache, libdirs);
  const outDir = resolve(project.dir, project.config?.outDir ?? 'bin');
  const dbg = join(outDir, `${basename(project.main, extname(project.main))}.dbg`);
  return { program, libdirs, ...(existsSync(dbg) ? { dbg } : {}) };
}

const dbgCache = new Map<string, { mtime: number; labels: Map<string, number> }>();
function labelAddresses(dbg: string | undefined): (name: string) => number | undefined {
  if (!dbg) return () => undefined;
  try {
    const mtime = statSync(dbg).mtimeMs;
    let hit = dbgCache.get(dbg);
    if (!hit || hit.mtime !== mtime) {
      const info = parseDebugDump(readFileSync(dbg, 'utf8'));
      const c64 = new Set(info.segments.filter((s) => !s.dest).map((s) => s.name));
      const labels = new Map<string, number>();
      for (const l of info.labels)
        if (c64.has(l.segment) && !labels.has(l.name)) labels.set(l.name, l.address);
      hit = { mtime, labels };
      dbgCache.set(dbg, hit);
    }
    const labels = hit.labels;
    return (name) => labels.get(name);
  } catch {
    return () => undefined;
  }
}

function context(p: ProjectContext): FeatureContext {
  return { catalog, labelAddress: labelAddresses(p.dbg), libdirs: p.libdirs, exists: (f) => existsSync(f) };
}

function lineBefore(uri: string, p: Position): string {
  const doc = documents.get(uri);
  if (!doc) return '';
  return doc.getText({ start: { line: p.line, character: 0 }, end: p });
}

// ── built-in catalog from the user's KickAss.jar ──────────────────────────────────────────

function loadCatalog(): void {
  const { java, kickassJar, cacheDir } = settings;
  if (!java || !kickassJar || !existsSync(kickassJar)) return;
  const jarKey = `${kickassJar}:${statSync(kickassJar).mtimeMs}`;
  const cacheFile = cacheDir ? join(cacheDir, 'kickass-catalog.json') : undefined;
  if (cacheFile && existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(readFileSync(cacheFile, 'utf8')) as { key: string; catalog: Catalog };
      if (cached.key === jarKey) {
        catalog = cached.catalog;
        return;
      }
    } catch {
      // re-read below
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'rasterkick-catalog-'));
  const src = join(dir, 'catalog.asm');
  writeFileSync(src, 'nop\n');
  execFile(
    java,
    ['-jar', kickassJar, src, '-odir', dir, '-asminfo', 'libraries|directives', '-asminfotostdout'],
    { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 },
    (err, stdout) => {
      if (err && !stdout) {
        connection.console.warn(`RasterKick: could not read the Kick Assembler catalog: ${err.message}`);
        return;
      }
      catalog = parseCatalog(stdout);
      connection.console.log(
        `RasterKick: Kick Assembler catalog: ${catalog.functions.length} functions, ${catalog.constants.length} constants, ${catalog.directives.length} directives.`,
      );
      if (cacheFile) {
        mkdirSync(dirname(cacheFile), { recursive: true });
        writeFileSync(cacheFile, JSON.stringify({ key: jarKey, catalog }));
      }
    },
  );
}

// ── workspace symbols: every .asm file under the workspace folders ──────────────────────────

function workspaceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 8 || out.length > 2000) return;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.startsWith('.') || e === 'node_modules' || e === 'bin') continue;
      const p = join(dir, e);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (/\.(asm|inc|s|lib)$/i.test(e)) out.push(p);
    }
  };
  for (const f of workspaceFolders) walk(f, 0);
  return out;
}

// ── LSP wiring ──────────────────────────────────────────────────────────────────────────────

connection.onInitialize((params: InitializeParams) => {
  settings = (params.initializationOptions as ServerSettings | undefined) ?? {};
  workspaceFolders = (params.workspaceFolders ?? []).map((f) => pathOf(f.uri));
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      definitionProvider: true,
      referencesProvider: true,
      documentHighlightProvider: true,
      renameProvider: { prepareProvider: true },
      documentSymbolProvider: true,
      workspaceSymbolProvider: true,
      hoverProvider: true,
      completionProvider: { triggerCharacters: ['.', '#'] },
      signatureHelpProvider: { triggerCharacters: ['(', ','] },
    },
    serverInfo: { name: 'RasterKick Kick Assembler language server' },
  };
});

connection.onInitialized(() => loadCatalog());

connection.onNotification('rasterkick/settings', (s: ServerSettings) => {
  const jarChanged = s.kickassJar !== settings.kickassJar || s.java !== settings.java;
  settings = s;
  if (jarChanged) loadCatalog();
});

documents.onDidOpen((e) => openByPath.set(key(pathOf(e.document.uri)), e.document.uri));
documents.onDidClose((e) => {
  openByPath.delete(key(pathOf(e.document.uri)));
  cache.invalidate(pathOf(e.document.uri));
});

const guard =
  <A extends { textDocument: { uri: string } }, R>(fn: (path: string, args: A) => R, fallback: R) =>
  (args: A): R => {
    try {
      return fn(pathOf(args.textDocument.uri), args);
    } catch (e) {
      connection.console.error(`RasterKick language server: ${(e as Error).stack ?? String(e)}`);
      return fallback;
    }
  };

connection.onDefinition(
  guard((path, a) => {
    const p = projectFor(path);
    return definition(p.program, path, a.position, context(p));
  }, []),
);
connection.onReferences(
  guard(
    (path, a) => references(projectFor(path).program, path, a.position, a.context.includeDeclaration),
    [],
  ),
);
connection.onDocumentHighlight(
  guard((path, a) => highlights(projectFor(path).program, path, a.position), []),
);
connection.onPrepareRename((a) => {
  const path = pathOf(a.textDocument.uri);
  const r = prepareRename(projectFor(path).program, path, a.position);
  if (typeof r === 'string') throw new ResponseError(0, r);
  return r;
});
connection.onRenameRequest((a) => {
  const path = pathOf(a.textDocument.uri);
  const r = rename(projectFor(path).program, path, a.position, a.newName);
  if (typeof r === 'string') throw new ResponseError(0, r);
  return r;
});
connection.onDocumentSymbol(guard((path) => documentSymbols(projectFor(path).program, path), []));
connection.onWorkspaceSymbol((a) => {
  const files = workspaceFiles().flatMap((path) => {
    const text = read(path);
    return text === undefined ? [] : [{ path, symbols: cache.get(path, text).symbols }];
  });
  return workspaceSymbols(files, a.query);
});
connection.onHover(
  guard((path, a) => {
    const p = projectFor(path);
    return hover(p.program, path, a.position, context(p));
  }, null),
);
connection.onCompletion(
  guard((path, a) => {
    const p = projectFor(path);
    return completions(p.program, path, a.position, lineBefore(a.textDocument.uri, a.position), context(p));
  }, []),
);
connection.onSignatureHelp(
  guard((path, a) => {
    const p = projectFor(path);
    return signatureHelp(p.program, path, a.position, lineBefore(a.textDocument.uri, a.position), context(p));
  }, null),
);

documents.listen(connection);
connection.listen();
