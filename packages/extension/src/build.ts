import * as vscode from 'vscode';
import { runBuild, type BuildResult, type Project } from '@rasterkick/core';
import { settings, strings } from './config';
import { projectDefines, projectKickassArgs, projectLibdirs, projectOutDir } from './project';
import { MissingToolError, reportMissingTool, type Toolchain } from './toolchain';

export interface BuildOutcome {
  readonly project: Project;
  readonly result: BuildResult;
}

/**
 * Builds projects with Kick Assembler and publishes problems to the Problems panel (B1).
 * One build per project at a time: starting a new one cancels the previous.
 */
export class BuildService implements vscode.Disposable {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('kickass');
  private readonly running = new Map<string, AbortController>();
  private readonly lastBuild = new Map<string, BuildOutcome>();
  /** Files each project last published problems for. */
  private readonly published = new Map<string, vscode.Uri[]>();
  private readonly onDidBuildEmitter = new vscode.EventEmitter<BuildOutcome>();
  /** Fires after every finished build (success or failure). */
  readonly onDidBuild = this.onDidBuildEmitter.event;

  constructor(
    private readonly toolchain: Toolchain,
    private readonly output: vscode.OutputChannel,
  ) {}

  /** The last finished build of a project, if any. */
  last(project: Project): BuildOutcome | undefined {
    return this.lastBuild.get(project.dir);
  }

  /**
   * Builds `project`. Returns undefined when the build could not start (missing tool) or was
   * cancelled; a failed build still returns its result.
   */
  async build(
    project: Project,
    write: (text: string) => void = (t) => this.output.append(t),
  ): Promise<BuildOutcome | undefined> {
    let java: string;
    let jar: string;
    try {
      java = this.toolchain.require('java');
      jar = this.toolchain.require('kickass_jar');
    } catch (e) {
      if (e instanceof MissingToolError) void reportMissingTool(e);
      else throw e;
      return undefined;
    }

    // Save dirty Kick Assembler files first: KickAss reads them from disk.
    await Promise.all(
      vscode.workspace.textDocuments
        .filter((d) => d.isDirty && d.languageId === 'kickass' && d.uri.scheme === 'file')
        .map((d) => d.save()),
    );

    this.running.get(project.dir)?.abort();
    const controller = new AbortController();
    this.running.set(project.dir, controller);

    const debugArtifacts = settings().get<string>('build.debugArtifacts') !== 'never';
    const rel = vscode.workspace.asRelativePath(project.main);
    write(
      `\n▶ Building ${rel}${project.ambiguous ? ' (guessed main file: add rasterkick.json to choose)' : ''}\n`,
    );

    try {
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: `$(sync~spin) Building ${rel}` },
        () =>
          runBuild(
            {
              java,
              kickassJar: jar,
              classpath: strings('kickass.classpath'),
              projectDir: project.dir,
              main: project.main,
              outDir: projectOutDir(project),
              debugArtifacts,
              libdirs: projectLibdirs(project),
              defines: projectDefines(project),
              extraArgs: projectKickassArgs(project),
            },
            { signal: controller.signal },
          ),
      );
      this.publishDiagnostics(project, result);
      this.logResult(result, write);
      const outcome = { project, result };
      this.lastBuild.set(project.dir, outcome);
      this.onDidBuildEmitter.fire(outcome);
      return outcome;
    } catch (e) {
      if (controller.signal.aborted) {
        write('Build cancelled.\n');
        return undefined;
      }
      throw e;
    } finally {
      if (this.running.get(project.dir) === controller) this.running.delete(project.dir);
    }
  }

  private publishDiagnostics(project: Project, result: BuildResult): void {
    // Clear this project's previous problems (including imported files outside its
    // directory, e.g. ../C64-Standards), keep other projects'.
    for (const uri of this.published.get(project.dir) ?? []) this.diagnostics.delete(uri);
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const p of result.problems) {
      if (!p.file || p.file.startsWith('KickAss.jar:')) continue;
      const range = new vscode.Range(
        Math.max(0, p.line1 - 1),
        Math.max(0, p.col1 - 1),
        Math.max(0, p.line2 - 1),
        Math.max(p.col2, p.col1) /* end column is inclusive in KickAss */,
      );
      const d = new vscode.Diagnostic(
        range,
        p.message,
        p.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
      );
      d.source = 'Kick Assembler';
      const list = byFile.get(p.file) ?? [];
      list.push(d);
      byFile.set(p.file, list);
    }
    const uris: vscode.Uri[] = [];
    for (const [file, list] of byFile) {
      const uri = vscode.Uri.file(file);
      this.diagnostics.set(uri, list);
      uris.push(uri);
    }
    this.published.set(project.dir, uris);
  }

  private logResult(result: BuildResult, write: (text: string) => void): void {
    for (const m of result.messages) write(`  ${m}\n`);
    if (result.ok) {
      const size = result.memoryMap.reduce((n, b) => n + (b.end - b.start + 1), 0);
      write(
        `✔ Built ${result.prg ? vscode.workspace.asRelativePath(result.prg) : '(no .prg)'} in ${result.durationMs} ms, ${size} bytes in ${result.memoryMap.length} blocks\n`,
      );
      for (const b of result.memoryMap) {
        write(`    ${b.segment.padEnd(10)} $${hex(b.start)}-$${hex(b.end)}  ${b.name}\n`);
      }
    } else {
      write(
        `✘ Build failed (${result.problems.length} problem${result.problems.length === 1 ? '' : 's'}):\n`,
      );
      for (const p of result.problems) {
        const where = p.file ? `${vscode.workspace.asRelativePath(p.file)}:${p.line1}:${p.col1}` : '?';
        write(`    ${where}  ${p.message}\n`);
      }
    }
  }

  dispose(): void {
    for (const c of this.running.values()) c.abort();
    this.diagnostics.dispose();
    this.onDidBuildEmitter.dispose();
  }
}

function hex(n: number): string {
  return n.toString(16).padStart(4, '0');
}
