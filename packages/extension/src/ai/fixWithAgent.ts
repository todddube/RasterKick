import * as vscode from 'vscode';
import { settings } from '../config';
import { projectVideo, resolveProjectQuiet } from '../project';
import type { AgentLog } from './agentLog';
import { AGENT_LABEL, chosenAgent, handOff } from './agents';

const SOURCE = 'Kick Assembler';

/** "✨ Fix with <agent>" on every Kick Assembler problem (spec/04-ai-agents.md §4). */
export class FixWithAgentProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    if (!settings().get<boolean>('ai.enabled', true)) return [];
    const ours = context.diagnostics.filter((d) => d.source === SOURCE);
    if (!ours.length) return [];
    const agent = AGENT_LABEL[chosenAgent()];
    return ours.map((d) => {
      const action = new vscode.CodeAction(`✨ Fix with ${agent}`, vscode.CodeActionKind.QuickFix);
      action.diagnostics = [d];
      action.command = {
        title: action.title,
        command: 'rasterkick.fixWithAgent',
        arguments: [document.uri, d],
      };
      return action;
    });
  }
}

function excerpt(doc: vscode.TextDocument, line: number, context: number): string {
  const from = Math.max(0, line - context);
  const to = Math.min(doc.lineCount - 1, line + context);
  const width = String(to + 1).length;
  const rows: string[] = [];
  for (let i = from; i <= to; i++) {
    rows.push(`${i === line ? '»' : ' '} ${String(i + 1).padStart(width)}  ${doc.lineAt(i).text}`);
  }
  return rows.join('\n');
}

/** Builds the prompt: error, surrounding code, project facts, and how to verify with rk_build. */
export async function buildFixPrompt(
  problems: readonly { uri: vscode.Uri; diagnostic: vscode.Diagnostic }[],
): Promise<string> {
  const contextLines = settings().get<number>('ai.contextLines', 30);
  const first = problems[0];
  const project = first ? resolveProjectQuiet(first.uri) : undefined;
  const parts: string[] = [
    problems.length === 1
      ? 'Fix this Kick Assembler build error.'
      : `Fix these ${problems.length} Kick Assembler build errors.`,
  ];
  for (const { uri, diagnostic } of problems.slice(0, 10)) {
    const doc = await vscode.workspace.openTextDocument(uri);
    const line = diagnostic.range.start.line;
    parts.push(
      `\n${vscode.workspace.asRelativePath(uri)}:${line + 1}:${diagnostic.range.start.character + 1}: ${diagnostic.message}\n` +
        '```asm\n' +
        excerpt(doc, line, Math.min(contextLines, problems.length > 1 ? 8 : contextLines)) +
        '\n```',
    );
  }
  if (problems.length > 10)
    parts.push(`\n…and ${problems.length - 10} more (run rk_diagnostics for the full list).`);
  if (project) {
    parts.push(
      `\nProject: main file ${vscode.workspace.asRelativePath(project.main)}, video standard ${projectVideo(project).toUpperCase()}` +
        `${projectVideo(project) === 'ntsc' ? ' (17095 cycles per frame: keep raster timing within it)' : ''}.`,
    );
  }
  parts.push(
    'Change only what the error needs. Then call the RasterKick MCP tool rk_build to rebuild and confirm there are no problems left ' +
      '(rk_diagnostics lists what VS Code currently shows).',
  );
  return parts.join('\n');
}

export async function fixWithAgent(
  log: AgentLog,
  uri?: vscode.Uri,
  diagnostic?: vscode.Diagnostic,
): Promise<void> {
  let problems: { uri: vscode.Uri; diagnostic: vscode.Diagnostic }[];
  if (uri && diagnostic) {
    problems = [{ uri, diagnostic }];
  } else {
    // Command palette: every Kick Assembler problem in the workspace.
    problems = vscode.languages
      .getDiagnostics()
      .flatMap(([u, list]) =>
        list.filter((d) => d.source === SOURCE).map((d) => ({ uri: u, diagnostic: d })),
      );
  }
  if (!problems.length) {
    void vscode.window.showInformationMessage('RasterKick: no Kick Assembler problems to fix. Build first?');
    return;
  }
  const prompt = await buildFixPrompt(problems);
  const folder = problems[0] ? vscode.workspace.getWorkspaceFolder(problems[0].uri) : undefined;
  await handOff(chosenAgent(), prompt, folder?.uri.fsPath, log);
}
