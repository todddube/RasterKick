import * as vscode from 'vscode';
import { FRAME_TIMING } from '@rasterkick/core';
import { updateSetting, type RunTarget } from './config';
import { activeSourceFile, projectRunTarget, projectVideo, resolveProjectQuiet } from './project';

const TARGET_LABEL: Record<RunTarget, string> = {
  vice: 'VICE',
  retrodebugger: 'RetroDebugger',
  ultimate: 'Ultimate',
  custom: 'Custom',
};

/** Status bar `▶ VICE · NTSC` (H1): shows where Run goes and the video standard; click for the menu. */
export class StatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(
    'rasterkick.status',
    vscode.StatusBarAlignment.Left,
    50,
  );
  private readonly subscriptions: vscode.Disposable[];

  constructor() {
    this.item.name = 'RasterKick';
    this.item.command = 'rasterkick.menu';
    this.subscriptions = [
      vscode.window.onDidChangeActiveTextEditor(() => this.refresh()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('rasterkick')) this.refresh();
      }),
      vscode.workspace.onDidSaveTextDocument((d) => {
        if (d.fileName.endsWith('rasterkick.json')) this.refresh();
      }),
    ];
    this.refresh();
  }

  refresh(): void {
    const file = activeSourceFile();
    if (!file || vscode.window.activeTextEditor?.document.languageId !== 'kickass') {
      this.item.hide();
      return;
    }
    const project = resolveProjectQuiet(file);
    const target = projectRunTarget(project);
    const video = projectVideo(project);
    const timing = FRAME_TIMING[video];
    this.item.text = `$(play) ${TARGET_LABEL[target]} · ${video.toUpperCase()}`;
    const md = new vscode.MarkdownString(
      `**RasterKick**\n\nRun target: **${TARGET_LABEL[target]}**  \nVideo: **${video.toUpperCase()}** (${timing.chip}, ${timing.rasterLines}×${timing.cyclesPerLine} = ${timing.cyclesPerFrame} cycles/frame)` +
        (project
          ? `  \nProject main: \`${vscode.workspace.asRelativePath(project.main)}\`${project.ambiguous ? ' *(guessed)*' : ''}`
          : '') +
        '\n\nClick for build, run, target, video and Doctor.',
    );
    this.item.tooltip = md;
    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
    for (const s of this.subscriptions) s.dispose();
  }
}

interface MenuItem extends vscode.QuickPickItem {
  run?: () => Thenable<unknown> | unknown;
}

/** The status bar menu: everyday actions without opening settings. */
export async function showMenu(): Promise<void> {
  const project = resolveProjectQuiet(activeSourceFile());
  const target = projectRunTarget(project);
  const video = projectVideo(project);
  const exec =
    (cmd: string, ...args: unknown[]) =>
    () =>
      vscode.commands.executeCommand(cmd, ...args);
  const items: MenuItem[] = [
    { label: '$(play) Build and Run', description: 'Ctrl+F5', run: exec('rasterkick.buildAndRun') },
    {
      label: '$(tools) Build',
      description: process.platform === 'darwin' ? '⇧⌘B' : 'Ctrl+Shift+B',
      run: exec('rasterkick.build'),
    },
    { label: 'Run target', kind: vscode.QuickPickItemKind.Separator },
    ...(['vice', 'retrodebugger', 'ultimate', 'custom'] as RunTarget[]).map((t) => ({
      label: `${t === target ? '$(check)' : '$(blank)'} ${TARGET_LABEL[t]}`,
      description: project?.config?.run?.target ? 'project overrides in rasterkick.json' : undefined,
      run: () => updateSetting('run.target', t),
    })),
    { label: 'Video standard', kind: vscode.QuickPickItemKind.Separator },
    {
      label: `$(arrow-swap) Switch to ${video === 'ntsc' ? 'PAL' : 'NTSC'}`,
      description: `now ${video.toUpperCase()}${project?.config?.video ? ' (set in rasterkick.json)' : ''}`,
      run: exec('rasterkick.toggleVideoStandard'),
    },
    { label: 'Setup', kind: vscode.QuickPickItemKind.Separator },
    {
      label: '$(settings-gear) Open Setup',
      description: 'paths, emulators, options',
      run: exec('rasterkick.openSetup'),
    },
    { label: '$(pulse) Doctor: check tools', run: exec('rasterkick.doctor') },
    {
      label: '$(cloud-download) Import settings from other C64 extensions',
      run: exec('rasterkick.importSettings'),
    },
    {
      label: '$(new-file) Create rasterkick.json for this project',
      run: exec('rasterkick.createProjectFile'),
    },
    {
      label: '$(gear) All RasterKick settings',
      run: exec('workbench.action.openSettings', '@ext:retrodub.rasterkick'),
    },
    {
      label: '$(book) Documentation',
      description: 'settings guide, running, AI, troubleshooting',
      run: exec('rasterkick.openDocs'),
    },
  ];
  const pick = await vscode.window.showQuickPick(items, {
    title: 'RasterKick',
    placeHolder: 'Build, run, switch target or video, check tools',
  });
  await pick?.run?.();
}

/** Flips NTSC ↔ PAL in rasterkick.json when the project sets it there, else in settings. */
export async function toggleVideoStandard(): Promise<void> {
  const project = resolveProjectQuiet(activeSourceFile());
  const next = projectVideo(project) === 'ntsc' ? 'pal' : 'ntsc';
  if (project?.config?.video && project.configPath) {
    const doc = await vscode.workspace.openTextDocument(project.configPath);
    const text = doc.getText();
    const replaced = text.replace(/("video"\s*:\s*")(ntsc|pal)(")/, `$1${next}$3`);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(text.length)), replaced);
    await vscode.workspace.applyEdit(edit);
    await doc.save();
  } else {
    await updateSetting('video.standard', next);
  }
  void vscode.window.setStatusBarMessage(`RasterKick: video standard is now ${next.toUpperCase()}`, 3000);
}
