import * as vscode from 'vscode';

/** User docs shipped in the VSIX (docs/*.md); the same files are browsable on GitHub. */
export const DOCS_ON_GITHUB = 'https://github.com/todddube/RasterKick/tree/main/packages/extension/docs';

export const DOCS: readonly { file: string; label: string; detail: string }[] = [
  { file: 'getting-started.md', label: 'Getting started', detail: 'Install the tools, build, run' },
  {
    file: 'settings.md',
    label: 'Settings',
    detail: 'Every setting, per-OS paths, rasterkick.json, where tools are found',
  },
  {
    file: 'building.md',
    label: 'Building',
    detail: 'Build, post-build steps (exomizer, .d64), the memory map, rasterkick.json',
  },
  {
    file: 'editing.md',
    label: 'Editing',
    detail: 'Problems while typing, go to definition, rename, hover, completion',
  },
  {
    file: 'running.md',
    label: 'Running',
    detail: 'VICE, RetroDebugger, custom command, status bar, NTSC/PAL',
  },
  {
    file: 'debugging.md',
    label: 'Debugging',
    detail: 'F5 in VICE: breakpoints, .break/.watch, stepping, registers, memory, disassembly',
  },
  {
    file: 'ai-agents.md',
    label: 'AI agents',
    detail: 'MCP tools, connecting Claude Code / Copilot / others, ✨ Fix',
  },
  {
    file: 'troubleshooting.md',
    label: 'Troubleshooting',
    detail: 'Doctor, macOS Gatekeeper, other .asm extensions, agents',
  },
];

interface DocItem extends vscode.QuickPickItem {
  open: () => Thenable<unknown>;
}

/** "RasterKick: Open Documentation": pick a guide; opens the bundled Markdown in the preview. */
export async function openDocs(extension: vscode.Extension<unknown>, file?: string): Promise<void> {
  const extensionUri = extension.extensionUri;
  const preview = (name: string) => () =>
    vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.joinPath(extensionUri, 'docs', name));
  if (file) {
    // Only the bundled guides (the argument can come from the Setup webview).
    if (!DOCS.some((d) => d.file === file)) throw new Error(`unknown documentation page ${file}`);
    await preview(file)();
    return;
  }
  const items: DocItem[] = [
    ...DOCS.map((d) => ({ label: `$(book) ${d.label}`, detail: d.detail, open: preview(d.file) })),
    { label: '', kind: vscode.QuickPickItemKind.Separator, open: async () => undefined },
    {
      label: '$(rocket) Get started walkthrough',
      open: () =>
        vscode.commands.executeCommand(
          'workbench.action.openWalkthrough',
          `${extension.id}#rasterkick.getStarted`,
          false,
        ),
    },
    {
      label: '$(github) Open on GitHub',
      detail: DOCS_ON_GITHUB,
      open: () => vscode.env.openExternal(vscode.Uri.parse(DOCS_ON_GITHUB)),
    },
  ];
  const pick = await vscode.window.showQuickPick(items, {
    title: 'RasterKick documentation',
    matchOnDetail: true,
  });
  await pick?.open();
}
