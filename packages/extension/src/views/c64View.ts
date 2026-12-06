import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { encodePng, indexedToRgb } from '@rasterkick/core';
import type { DebugWatcher } from '../ai/debugTools';

/** RetroDebugger renders the screen itself: a PNG. */
export interface PngScreen {
  png: string;
  width: number;
  height: number;
  running: boolean;
}

/** What the debug adapter's `rasterkick/screen` request returns (VICE: indexed pixels). */
export type AnyScreen = ScreenFrame | PngScreen;

export function isPngScreen(f: AnyScreen): f is PngScreen {
  return 'png' in f;
}

export interface ScreenFrame {
  width: number;
  height: number;
  innerX: number;
  innerY: number;
  innerWidth: number;
  innerHeight: number;
  /** base64, one palette index per pixel */
  pixels: string;
  palette: [number, number, number][];
  running: boolean;
}

/** The visible picture: the 320 × 200 screen plus the border a real monitor shows. */
export function visibleArea(
  f: Pick<ScreenFrame, 'width' | 'height' | 'innerX' | 'innerY' | 'innerWidth' | 'innerHeight'>,
) {
  const x = Math.max(0, f.innerX - 32);
  const y = Math.max(0, f.innerY - 35);
  return {
    x,
    y,
    width: Math.min(f.width - x, f.innerWidth + 64),
    height: Math.min(f.height - y, f.innerHeight + 70),
  };
}

/** Renders a frame to PNG (cropped to the visible area unless `full`). */
export function framePng(f: AnyScreen, scale = 1, full = false): Buffer {
  if (isPngScreen(f)) return Buffer.from(f.png, 'base64');
  const crop = full ? { x: 0, y: 0, width: f.width, height: f.height } : visibleArea(f);
  const img = indexedToRgb(
    { width: f.width, pixels: Buffer.from(f.pixels, 'base64'), palette: f.palette },
    crop,
    scale,
  );
  return encodePng(img.width, img.height, img.rgb);
}

/**
 * The "C64" view in Run and Debug (spec E1, E2): the emulator's screen and the VIC-II state,
 * refreshed on every stop. Capture and Live also work while the program runs.
 */
export class C64ViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly id = 'rasterkick.c64';
  private view: vscode.WebviewView | undefined;
  private live: NodeJS.Timeout | undefined;
  private last: AnyScreen | undefined;
  private busy = false;
  private readonly subscription: vscode.Disposable;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly watcher: DebugWatcher,
  ) {
    this.subscription = watcher.onDidChange(() => {
      const session = watcher.current();
      if (!session) {
        this.stopLive();
        void this.view?.webview.postMessage({ type: 'idle' });
      } else if (watcher.state(session).stopped) void this.refresh();
      else void this.view?.webview.postMessage({ type: 'running' });
    });
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    view.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    const nonce = randomBytes(16).toString('base64');
    const script = view.webview.asWebviewUri(vscode.Uri.joinPath(dist, 'c64view.js'));
    const style = view.webview.asWebviewUri(vscode.Uri.joinPath(dist, 'c64view.css'));
    view.webview.html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${view.webview.cspSource} data:; style-src ${view.webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style.toString()}">
</head><body>
<main id="app"></main>
<script type="module" nonce="${nonce}" src="${script.toString()}"></script>
</body></html>`;
    view.webview.onDidReceiveMessage((m: { type: string; on?: boolean; full?: boolean }) => {
      if (m.type === 'ready' || m.type === 'capture') void this.refresh();
      else if (m.type === 'live') this.setLive(m.on === true);
      else if (m.type === 'save') void this.save(m.full === true);
    });
    view.onDidDispose(() => {
      this.stopLive();
      this.view = undefined;
    });
  }

  private async refresh(): Promise<void> {
    const session = this.watcher.current();
    if (!this.view || !session) {
      void this.view?.webview.postMessage({ type: 'idle' });
      return;
    }
    if (this.busy) return;
    this.busy = true;
    try {
      const screen = (await session.customRequest('rasterkick/screen')) as AnyScreen;
      const vic = (await session.customRequest('rasterkick/vic')) as { vic: unknown; text: string[] };
      this.last = screen;
      void this.view.webview.postMessage({
        type: 'frame',
        screen,
        crop: isPngScreen(screen) ? undefined : visibleArea(screen),
        vic: vic.vic,
      });
    } catch (e) {
      void this.view.webview.postMessage({ type: 'error', message: (e as Error).message });
    } finally {
      this.busy = false;
    }
  }

  private setLive(on: boolean): void {
    this.stopLive();
    if (on) this.live = setInterval(() => void this.refresh(), 250);
  }

  private stopLive(): void {
    if (this.live) clearInterval(this.live);
    this.live = undefined;
  }

  private async save(full: boolean): Promise<void> {
    if (!this.last) return;
    const target = await vscode.window.showSaveDialog({
      filters: { 'PNG image': ['png'] },
      defaultUri: vscode.Uri.joinPath(
        vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(process.cwd()),
        'c64-screen.png',
      ),
    });
    if (!target) return;
    await writeFile(target.fsPath, framePng(this.last, 2, full));
    void vscode.window.showInformationMessage(
      `RasterKick: saved ${vscode.workspace.asRelativePath(target)}.`,
    );
  }

  dispose(): void {
    this.stopLive();
    this.subscription.dispose();
  }
}
