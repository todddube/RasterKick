import * as vscode from 'vscode';
import type { BuildService } from '../build';
import { settings } from '../config';
import { resolveProjectQuiet } from '../project';

/**
 * Problems while you type (spec C2): a debounced Kick Assembler run over the project as the
 * editor has it. Kick Assembler starts in ~0.2–0.3 s (spike S5), so no persistent helper.
 */
export class LiveCheck implements vscode.Disposable {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly builds: BuildService) {
    this.subscriptions = [
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.languageId === 'kickass' && e.contentChanges.length) this.schedule(e.document);
      }),
      vscode.workspace.onDidOpenTextDocument((d) => {
        if (d.languageId === 'kickass') this.schedule(d, 0);
      }),
    ];
    for (const d of vscode.workspace.textDocuments) if (d.languageId === 'kickass') this.schedule(d, 0);
  }

  private schedule(doc: vscode.TextDocument, delay = settings().get<number>('check.delay', 500)): void {
    if (doc.uri.scheme !== 'file' || !settings(doc.uri).get<boolean>('check.onType', true)) return;
    const project = resolveProjectQuiet(doc.uri);
    if (!project) return;
    clearTimeout(this.timers.get(project.dir));
    this.timers.set(
      project.dir,
      setTimeout(() => {
        this.timers.delete(project.dir);
        const unsaved = vscode.workspace.textDocuments
          .filter((d) => d.isDirty && d.languageId === 'kickass' && d.uri.scheme === 'file')
          .map((d) => ({ path: d.uri.fsPath, text: d.getText() }));
        void this.builds.check(project, unsaved);
      }, delay),
    );
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    for (const s of this.subscriptions) s.dispose();
  }
}
