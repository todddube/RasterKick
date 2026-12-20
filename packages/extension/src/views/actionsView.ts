import * as vscode from 'vscode';
import { existsSync } from 'node:fs';
import { FRAME_TIMING } from '@rasterkick/core';
import type { BuildService } from '../build';
import { activeSourceFile, projectRunTarget, projectVideo, resolveProjectQuiet } from '../project';

type SectionId = 'build' | 'project' | 'tools' | 'ai' | 'setup';

interface Action {
  label: string;
  icon: string;
  command: string;
  args?: unknown[];
  description?: string;
  tooltip?: string;
}

const RUN_TARGET_LABEL = {
  vice: 'VICE',
  retrodebugger: 'RetroDebugger',
  ultimate: 'Ultimate',
  custom: 'Custom',
};

const SECTIONS: { id: SectionId; label: string; icon: string }[] = [
  { id: 'build', label: 'Build & Run', icon: 'play' },
  { id: 'project', label: 'Project', icon: 'folder-opened' },
  { id: 'tools', label: 'Tools', icon: 'tools' },
  { id: 'ai', label: 'AI Agent', icon: 'sparkle' },
  { id: 'setup', label: 'Setup & Help', icon: 'settings-gear' },
];

const STATIC_ACTIONS: Partial<Record<SectionId, Action[]>> = {
  build: [
    {
      label: 'Build',
      icon: 'tools',
      command: 'rasterkick.build',
      tooltip: 'Assemble the project with Kick Assembler',
    },
    {
      label: 'Build and Run',
      icon: 'play',
      command: 'rasterkick.buildAndRun',
      tooltip: 'Build, then start it on the run target',
    },
    {
      label: 'Build and Debug',
      icon: 'debug-alt',
      command: 'rasterkick.debug',
      description: 'F5',
      tooltip: 'Build and start a debug session (breakpoints, stepping, memory)',
    },
    {
      label: 'Run Last Build',
      icon: 'debug-rerun',
      command: 'rasterkick.run',
      tooltip: 'Run the previous build without rebuilding',
    },
    { label: 'Stop Emulator', icon: 'debug-stop', command: 'rasterkick.stopEmulator' },
  ],
  tools: [
    {
      label: 'Memory Map',
      icon: 'layout',
      command: 'rasterkick.showMemoryMap',
      tooltip: 'Where the last build sits in the 64 KiB',
    },
    {
      label: 'Add Raster Breakpoint…',
      icon: 'debug-breakpoint-function',
      command: 'rasterkick.addRasterBreakpoint',
    },
    {
      label: 'Add Post-Build Step…',
      icon: 'add',
      command: 'rasterkick.addPostBuildStep',
      tooltip: 'exomizer, .d64, …',
    },
    {
      label: 'Send to Ultimate',
      icon: 'rocket',
      command: 'rasterkick.sendToUltimate',
      tooltip: 'Build and run on an Ultimate over the network',
    },
  ],
  ai: [
    { label: 'Fix Build Errors with AI', icon: 'sparkle', command: 'rasterkick.fixWithAgent' },
    { label: 'Connect an AI Agent…', icon: 'plug', command: 'rasterkick.configureAgents' },
    { label: 'Install Agent Skills…', icon: 'book', command: 'rasterkick.installSkills' },
    { label: 'Agent Tool Log', icon: 'output', command: 'rasterkick.showAgentLog' },
  ],
  setup: [
    {
      label: 'Open Setup',
      icon: 'settings-gear',
      command: 'rasterkick.openSetup',
      tooltip: 'Paths, emulators and options in one place',
    },
    { label: 'Doctor: Check Tools', icon: 'pulse', command: 'rasterkick.doctor' },
    {
      label: 'Import Settings…',
      icon: 'cloud-download',
      command: 'rasterkick.importSettings',
      tooltip: 'From other C64 extensions',
    },
    {
      label: 'All Settings',
      icon: 'gear',
      command: 'workbench.action.openSettings',
      args: ['@ext:retrodub.rasterkick'],
    },
    { label: 'Documentation', icon: 'book', command: 'rasterkick.openDocs' },
  ],
};

type Node = { section: (typeof SECTIONS)[number] } | { action: Action };

/**
 * The RasterKick sidebar (Activity Bar): every common action in one collapsible tree, so nothing
 * depends on knowing the command palette. The Project section reflects the active .asm file.
 */
export class ActionsViewProvider implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  static readonly id = 'rasterkick.actions';
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly subscriptions: vscode.Disposable[];

  constructor(builds: BuildService) {
    const refresh = (): void => this.changed.fire();
    this.subscriptions = [
      this.changed,
      vscode.window.onDidChangeActiveTextEditor(refresh),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('rasterkick')) refresh();
      }),
      vscode.workspace.onDidSaveTextDocument((d) => {
        if (d.fileName.endsWith('rasterkick.json')) refresh();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(refresh),
      builds.onDidBuild(refresh),
    ];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if ('section' in node) {
      const open = node.section.id === 'build' || node.section.id === 'project';
      const item = new vscode.TreeItem(
        node.section.label,
        open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.id = `section.${node.section.id}`;
      item.iconPath = new vscode.ThemeIcon(node.section.icon);
      item.contextValue = 'section';
      return item;
    }
    const a = node.action;
    const item = new vscode.TreeItem(a.label, vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon(a.icon);
    item.description = a.description;
    item.tooltip = a.tooltip ?? a.label;
    item.command = { command: a.command, title: a.label, arguments: a.args };
    item.contextValue = 'action';
    return item;
  }

  getChildren(node?: Node): Node[] {
    if (!node) return SECTIONS.map((section) => ({ section }));
    if (!('section' in node)) return [];
    const id = node.section.id;
    const actions = id === 'project' ? this.projectActions() : (STATIC_ACTIONS[id] ?? []);
    return actions.map((action) => ({ action }));
  }

  private projectActions(): Action[] {
    const file = activeSourceFile();
    const project = resolveProjectQuiet(file);
    if (!project) {
      return [
        {
          label: 'No Kick Assembler project',
          icon: 'info',
          command: 'rasterkick.openDocs',
          args: ['getting-started.md'],
          description: 'open a .asm file',
          tooltip:
            'Open a .asm file (or a folder with one), then this section shows its settings. Click for the getting-started guide.',
        },
      ];
    }
    const target = projectRunTarget(project);
    const video = projectVideo(project);
    const timing = FRAME_TIMING[video];
    const actions: Action[] = [
      {
        label: 'Main file',
        icon: 'file-code',
        command: 'vscode.open',
        args: [vscode.Uri.file(project.main)],
        description: vscode.workspace.asRelativePath(project.main) + (project.ambiguous ? ' (guessed)' : ''),
        tooltip: project.ambiguous
          ? 'RasterKick guessed this entry file. Add a rasterkick.json with "main" to be explicit.'
          : 'The file Kick Assembler is run on',
      },
      {
        label: 'Run target',
        icon: 'vm-running',
        command: 'rasterkick.menu',
        description: RUN_TARGET_LABEL[target],
        tooltip: 'Click to switch between VICE, RetroDebugger, Ultimate and Custom',
      },
      {
        label: 'Video standard',
        icon: 'device-desktop',
        command: 'rasterkick.toggleVideoStandard',
        description: video.toUpperCase(),
        tooltip: `${timing.chip}, ${timing.rasterLines}×${timing.cyclesPerLine} = ${timing.cyclesPerFrame} cycles/frame. Click to toggle NTSC/PAL.`,
      },
    ];
    actions.push(
      project.configPath && existsSync(project.configPath)
        ? {
            label: 'rasterkick.json',
            icon: 'json',
            command: 'vscode.open',
            args: [vscode.Uri.file(project.configPath)],
            tooltip: 'Project settings (main file, target, video, post-build steps)',
          }
        : {
            label: 'Create rasterkick.json',
            icon: 'new-file',
            command: 'rasterkick.createProjectFile',
            tooltip: 'Pin the main file, target and video standard for this project',
          },
    );
    return actions;
  }

  dispose(): void {
    for (const s of this.subscriptions) s.dispose();
  }
}
