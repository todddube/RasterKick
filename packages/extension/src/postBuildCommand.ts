import * as vscode from 'vscode';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { POST_BUILD_PRESETS, PROJECT_FILE, type PostBuildStep } from '@rasterkick/core';
import { resolveProject } from './project';

/** "RasterKick: Add Post-Build Step…": a preset or a custom command, added to rasterkick.json. */
export async function addPostBuildStep(): Promise<void> {
  const project = resolveProject();
  if (!project) return;
  interface Item extends vscode.QuickPickItem {
    step?: PostBuildStep;
  }
  const items: Item[] = [
    ...POST_BUILD_PRESETS.map((p) => ({ label: p.label, detail: p.detail, step: p.step })),
    { label: 'Custom command…', detail: 'Any program with arguments; ${prg} is the built program' },
  ];
  const pick = await vscode.window.showQuickPick(items, { title: 'RasterKick: add a post-build step' });
  if (!pick) return;
  let step = pick.step;
  if (!step) {
    const line = await vscode.window.showInputBox({
      title: 'Post-build command',
      prompt:
        'Program and arguments, separated by spaces (no shell). Variables: ${prg} ${name} ${outDir} ${projectDir} ${video}',
      placeHolder: 'petcat -w2 -o ${outDir}/${name}.bas -- ${prg}',
    });
    const parts = line?.match(/"[^"]*"|\S+/g)?.map((p) => p.replace(/^"|"$/g, ''));
    if (!parts?.length) return;
    step = { run: parts[0]!, args: parts.slice(1) };
  }
  const file = project.configPath ?? join(project.dir, PROJECT_FILE);
  let config: Record<string, unknown>;
  if (existsSync(file)) {
    try {
      config = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    } catch {
      void vscode.window.showErrorMessage(`RasterKick: ${basename(file)} is not valid JSON; fix it first.`);
      return;
    }
  } else {
    config = { main: relative(project.dir, project.main).replace(/\\/g, '/') };
  }
  const steps = Array.isArray(config.postBuild) ? (config.postBuild as PostBuildStep[]) : [];
  config.postBuild = [...steps, step];
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc);
  void vscode.window.showInformationMessage(
    `RasterKick: added "${step.name ?? step.run}"; it runs after every successful build.`,
  );
}
