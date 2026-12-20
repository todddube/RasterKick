import * as vscode from 'vscode';

/**
 * Transparency log (spec/04-ai-agents.md §6): every tool call an agent makes through the
 * bridge is recorded in the "RasterKick: Agent" output channel: tool, arguments, duration.
 */
export class AgentLog implements vscode.Disposable {
  private readonly channel = vscode.window.createOutputChannel('RasterKick: Agent');

  private readonly onDidRecordEmitter = new vscode.EventEmitter<{ tool: string; ms: number }>();
  readonly onDidRecord = this.onDidRecordEmitter.event;

  record(tool: string, args: Record<string, unknown>, ms: number): void {
    this.onDidRecordEmitter.fire({ tool, ms });
    const shown = Object.keys(args).length ? ` ${JSON.stringify(args)}` : '';
    this.channel.appendLine(`${new Date().toISOString()}  ${tool}${shown}  (${ms} ms)`);
  }

  note(text: string): void {
    this.channel.appendLine(`${new Date().toISOString()}  ${text}`);
  }

  show(): void {
    this.channel.show(true);
  }

  dispose(): void {
    this.onDidRecordEmitter.dispose();
    this.channel.dispose();
  }
}
