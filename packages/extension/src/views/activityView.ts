import * as vscode from 'vscode';
import { basename } from 'node:path';
import type { BuildService } from '../build';
import type { RunService } from '../run';
import type { AgentLog } from '../ai/agentLog';
import { formatClock, type ActivityEntry, type ActivityLog } from './activityLog';

const DEBUG_TYPE = 'rasterkick';

/** Feeds the log from builds, runs, debug sessions and agent tool calls. */
export function collectActivity(
  log: ActivityLog,
  builds: BuildService,
  runs: RunService,
  agentLog: AgentLog,
): vscode.Disposable[] {
  return [
    builds.onDidBuild(({ project, result }) => {
      const name = result.prg ? basename(result.prg) : basename(project.main);
      if (result.ok) {
        log.add({
          kind: 'build',
          text: `Built ${name}`,
          detail: `${result.durationMs} ms`,
          command: 'rasterkick.run',
        });
      } else {
        const n = result.problems.length;
        log.add({
          kind: 'build',
          ok: false,
          text: `Build failed: ${basename(project.main)}`,
          detail: `${n} problem${n === 1 ? '' : 's'}`,
          command: 'workbench.actions.view.problems',
        });
      }
    }),
    runs.onDidRun((e) =>
      log.add({
        kind: 'run',
        text: e.stopped
          ? `Stopped ${e.stopped} emulator${e.stopped === 1 ? '' : 's'}`
          : `Running on ${e.target}`,
        detail: e.stopped ? undefined : basename(e.prg ?? ''),
        command: e.stopped ? undefined : 'rasterkick.stopEmulator',
      }),
    ),
    vscode.debug.onDidStartDebugSession((s) => {
      if (s.type === DEBUG_TYPE) {
        log.add({ kind: 'debug', text: 'Debug session started', command: 'workbench.view.debug' });
      }
    }),
    vscode.debug.onDidTerminateDebugSession((s) => {
      if (s.type === DEBUG_TYPE) log.add({ kind: 'debug', text: 'Debug session ended' });
    }),
    agentLog.onDidRecord((e) =>
      log.add({
        kind: 'agent',
        text: `Agent: ${e.tool}`,
        detail: `${e.ms} ms`,
        command: 'rasterkick.showAgentLog',
      }),
    ),
  ];
}

const ICON: Record<ActivityEntry['kind'], string> = {
  build: 'tools',
  run: 'play',
  debug: 'debug-alt',
  agent: 'sparkle',
  info: 'info',
};

type Node = { status: string; command: string; label: string } | { entry: ActivityEntry };

/** "Activity" view: a live, newest-first list of what RasterKick is doing, each row clickable. */
export class ActivityViewProvider implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  static readonly id = 'rasterkick.activity';
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly subscriptions: vscode.Disposable[];

  constructor(
    private readonly log: ActivityLog,
    private readonly runs: RunService,
  ) {
    const refresh = (): void => this.changed.fire();
    this.subscriptions = [
      this.changed,
      log.onDidChange(refresh),
      vscode.debug.onDidChangeActiveDebugSession(refresh),
    ];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if ('status' in node) {
      const item = new vscode.TreeItem(node.status, vscode.TreeItemCollapsibleState.None);
      item.iconPath = new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.green'));
      item.description = node.label;
      item.tooltip = `${node.status}. Click to ${node.label.toLowerCase()}.`;
      item.command = { command: node.command, title: node.label };
      return item;
    }
    const e = node.entry;
    const item = new vscode.TreeItem(e.text, vscode.TreeItemCollapsibleState.None);
    item.id = `activity.${e.id}`;
    item.iconPath = e.ok
      ? new vscode.ThemeIcon(ICON[e.kind])
      : new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground'));
    item.description = [formatClock(e.time), e.detail].filter(Boolean).join(' · ');
    item.tooltip = `${e.text}${e.detail ? ` (${e.detail})` : ''} at ${e.time.toLocaleTimeString()}`;
    if (e.command) item.command = { command: e.command, title: e.text, arguments: [...(e.args ?? [])] };
    return item;
  }

  getChildren(): Node[] {
    const nodes: Node[] = [];
    if (vscode.debug.activeDebugSession?.type === DEBUG_TYPE) {
      nodes.push({ status: 'Debugging', label: 'Stop', command: 'workbench.action.debug.stop' });
    } else if (this.runs.isRunning()) {
      nodes.push({ status: 'Emulator running', label: 'Stop', command: 'rasterkick.stopEmulator' });
    }
    for (const entry of this.log.list()) nodes.push({ entry });
    return nodes;
  }

  dispose(): void {
    for (const s of this.subscriptions) s.dispose();
  }
}
