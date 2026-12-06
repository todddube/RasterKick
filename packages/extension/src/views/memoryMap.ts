import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { memoryMapReport, parseDebugDump, type Project } from '@rasterkick/core';
import type { BuildService } from '../build';
import { projectOutDir, resolveProject } from '../project';

/**
 * Memory Map (spec B6): where the last build put everything in the 64 KiB, over the C64's
 * fixed areas, with overlaps, I/O/ROM warnings and free RAM. Refreshes after every build.
 */
export class MemoryMapPanel implements vscode.Disposable {
  private static current: MemoryMapPanel | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    private project: Project,
    builds: BuildService,
  ) {
    const dist = vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview');
    const nonce = randomBytes(16).toString('base64');
    const w = panel.webview;
    w.options = { enableScripts: true, localResourceRoots: [dist] };
    w.html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(dist, 'memorymap.css')).toString()}">
<title>Memory Map</title></head><body>
<main id="app"><p class="hint">Loading…</p></main>
<script type="module" nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(dist, 'memorymap.js')).toString()}"></script>
</body></html>`;
    this.disposables.push(
      panel.onDidDispose(() => this.dispose()),
      w.onDidReceiveMessage((m: { type: string; file?: string; line?: number }) => {
        if (m.type === 'ready') this.refresh();
        else if (m.type === 'open' && m.file && existsSync(m.file)) {
          void vscode.window.showTextDocument(vscode.Uri.file(m.file), {
            selection: new vscode.Range((m.line ?? 1) - 1, 0, (m.line ?? 1) - 1, 0),
            viewColumn: vscode.ViewColumn.One,
          });
        } else if (m.type === 'build') void vscode.commands.executeCommand('rasterkick.build');
      }),
      builds.onDidBuild((outcome) => {
        if (outcome.project.dir === this.project.dir) {
          this.project = outcome.project;
          this.refresh();
        }
      }),
    );
  }

  static show(context: vscode.ExtensionContext, builds: BuildService): void {
    const project = resolveProject();
    if (!project) return;
    if (MemoryMapPanel.current) {
      MemoryMapPanel.current.project = project;
      MemoryMapPanel.current.panel.reveal(vscode.ViewColumn.Beside);
      MemoryMapPanel.current.refresh();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'rasterkick.memoryMap',
      'Memory Map',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: false,
      },
    );
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'images', 'icon.png');
    MemoryMapPanel.current = new MemoryMapPanel(panel, context, project, builds);
  }

  private refresh(): void {
    const p = this.project;
    const dbg = join(resolve(p.dir, projectOutDir(p)), `${basename(p.main, extname(p.main))}.dbg`);
    this.panel.title = `Memory Map: ${basename(p.main)}`;
    if (!existsSync(dbg)) {
      void this.panel.webview.postMessage({ type: 'empty', main: basename(p.main) });
      return;
    }
    try {
      const report = memoryMapReport(parseDebugDump(readFileSync(dbg, 'utf8')));
      void this.panel.webview.postMessage({ type: 'map', main: basename(p.main), report });
    } catch (e) {
      void this.panel.webview.postMessage({ type: 'error', message: (e as Error).message });
    }
  }

  dispose(): void {
    MemoryMapPanel.current = undefined;
    for (const d of this.disposables) d.dispose();
    this.panel.dispose();
  }
}
