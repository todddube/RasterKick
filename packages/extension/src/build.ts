import * as vscode from 'vscode';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  ALL_TOOLS,
  runBuild,
  runPostBuild,
  type BuildResult,
  type PostBuildResult,
  type Project,
  type ToolKey,
} from '@rasterkick/core';
import { settings, strings } from './config';
import { projectDefines, projectKickassArgs, projectLibdirs, projectOutDir, projectVideo } from './project';
import { MissingToolError, reportMissingTool, type Toolchain } from './toolchain';

export interface BuildOutcome {
  readonly project: Project;
  readonly result: BuildResult;
  /** Post-build steps (rasterkick.json postBuild), when there were any. */
  readonly postBuild?: readonly PostBuildResult[];
}

/**
 * Builds projects with Kick Assembler and publishes problems to the Problems panel (B1).
 * One build per project at a time: starting a new one cancels the previous.
 */
export class BuildService implements vscode.Disposable {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('kickass');
  private readonly running = new Map<string, AbortController>();
  private readonly lastBuild = new Map<string, BuildOutcome>();
  private readonly checks = new Map<string, AbortController>();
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
    this.checks.get(project.dir)?.abort();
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
      const postBuild =
        result.ok && result.prg ? await this.postBuild(project, result, write, controller.signal) : undefined;
      const outcome: BuildOutcome = { project, result, ...(postBuild ? { postBuild } : {}) };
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

  /**
   * On-type check (C2): assembles the project as the editor has it, unsaved buffers included
   * (`-replacefile`), into a temporary directory, and publishes the problems exactly like a
   * build. Never touches bin/ and never saves. Silently skipped when a tool is missing or a
   * real build is running.
   */
  async check(
    project: Project,
    unsaved: readonly { path: string; text: string }[],
  ): Promise<BuildResult | undefined> {
    const java = this.toolchain.find('java')?.path;
    const jar = this.toolchain.find('kickass_jar')?.path;
    if (!java || !jar || this.running.has(project.dir)) return undefined;
    this.checks.get(project.dir)?.abort();
    const controller = new AbortController();
    this.checks.set(project.dir, controller);
    const tmp = await mkdtemp(join(tmpdir(), 'rasterkick-check-'));
    try {
      const replace: string[] = [];
      for (const [i, f] of unsaved.entries()) {
        const copy = join(tmp, `${i}-${basename(f.path)}`);
        await writeFile(copy, f.text, 'utf8');
        replace.push('-replacefile', f.path, copy);
      }
      const result = await runBuild(
        {
          java,
          kickassJar: jar,
          classpath: strings('kickass.classpath'),
          projectDir: project.dir,
          main: project.main,
          outDir: join(tmp, 'out'),
          debugArtifacts: false,
          libdirs: projectLibdirs(project),
          defines: projectDefines(project),
          extraArgs: [...projectKickassArgs(project), ...replace],
        },
        { signal: controller.signal },
      );
      // A build that started meanwhile has the newer word.
      if (!controller.signal.aborted && !this.running.has(project.dir))
        this.publishDiagnostics(project, result);
      return result;
    } catch {
      return undefined; // cancelled by a newer check
    } finally {
      if (this.checks.get(project.dir) === controller) this.checks.delete(project.dir);
      void rm(tmp, { recursive: true, force: true });
    }
  }

  /** B5: rasterkick.json `postBuild` steps, in order, after a successful build. */
  private async postBuild(
    project: Project,
    result: BuildResult,
    write: (text: string) => void,
    signal: AbortSignal,
  ): Promise<PostBuildResult[] | undefined> {
    const steps = project.config?.postBuild ?? [];
    if (!steps.length || !result.prg) return undefined;
    const tool = (name: string): string | undefined => {
      const key = name.toLowerCase() as ToolKey;
      if ((ALL_TOOLS as readonly string[]).includes(key)) return this.toolchain.find(key)?.path;
      return undefined;
    };
    const results = await runPostBuild(
      steps,
      {
        prg: result.prg,
        dbg: result.dbg,
        vs: result.vs,
        projectDir: project.dir,
        video: projectVideo(project),
      },
      tool,
      (t) => write(`  ${t}`),
      signal,
    );
    const failed = results.find((r) => r.code !== 0);
    if (failed) {
      write(
        `✘ Post-build step "${failed.step.name ?? failed.step.run}" failed (${failed.code === null ? 'could not start' : `exit ${failed.code}`})\n`,
      );
      void vscode.window
        .showErrorMessage(
          `RasterKick: post-build step "${failed.step.name ?? failed.step.run}" failed.`,
          'Show Output',
        )
        .then((pick) => pick && this.output.show(true));
    } else {
      write(`✔ ${results.length} post-build step${results.length === 1 ? '' : 's'} done\n`);
    }
    return results;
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
    for (const c of this.checks.values()) c.abort();
    this.diagnostics.dispose();
    this.onDidBuildEmitter.dispose();
  }
}

function hex(n: number): string {
  return n.toString(16).padStart(4, '0');
}
