import * as vscode from 'vscode';
import type { BuildService } from './build';
import { resolveProject } from './project';

interface RasterKickTaskDefinition extends vscode.TaskDefinition {
  readonly type: 'rasterkick';
  readonly task: 'build';
  readonly file?: string;
}

/**
 * `rasterkick` task type (B1): "RasterKick: build" shows up in Run Build Task and can be
 * referenced from tasks.json / launch.json preLaunchTask. It runs the same BuildService as the
 * commands, so problems land in the Problems panel either way.
 */
export class RasterKickTaskProvider implements vscode.TaskProvider {
  static readonly type = 'rasterkick';

  constructor(private readonly builds: BuildService) {}

  provideTasks(): vscode.Task[] {
    return [this.makeTask({ type: 'rasterkick', task: 'build' })];
  }

  resolveTask(task: vscode.Task): vscode.Task | undefined {
    const def = task.definition as RasterKickTaskDefinition;
    return def.task === 'build' ? this.makeTask(def, task.scope) : undefined;
  }

  private makeTask(def: RasterKickTaskDefinition, scope?: vscode.Task['scope']): vscode.Task {
    const task = new vscode.Task(
      def,
      scope ?? vscode.TaskScope.Workspace,
      'build',
      'RasterKick',
      new vscode.CustomExecution(async () => new BuildTerminal(this.builds, def)),
    );
    task.group = vscode.TaskGroup.Build;
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Silent, clear: true };
    return task;
  }
}

class BuildTerminal implements vscode.Pseudoterminal {
  private readonly writeEmitter = new vscode.EventEmitter<string>();
  private readonly closeEmitter = new vscode.EventEmitter<number>();
  readonly onDidWrite = this.writeEmitter.event;
  readonly onDidClose = this.closeEmitter.event;

  constructor(
    private readonly builds: BuildService,
    private readonly def: RasterKickTaskDefinition,
  ) {}

  open(): void {
    void this.run();
  }

  close(): void {
    // nothing to clean up: the build itself is cancelled by the next build
  }

  private async run(): Promise<void> {
    const write = (t: string): void => this.writeEmitter.fire(t.replace(/\r?\n/g, '\r\n'));
    const project = resolveProject(this.def.file ? vscode.Uri.file(this.def.file) : undefined);
    if (!project) {
      write('No Kick Assembler project to build.\n');
      this.closeEmitter.fire(1);
      return;
    }
    const outcome = await this.builds.build(project, write);
    this.closeEmitter.fire(outcome?.result.ok ? 0 : 1);
  }
}
