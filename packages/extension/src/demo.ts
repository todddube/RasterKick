import * as vscode from 'vscode';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Screenshot mode, only when the environment variable RASTERKICK_DEMO is set (never for users):
 * opens the RasterKick sidebar (or closes it, for `collapsed`), builds the open file and, for
 * `run`, starts it in VICE, so documentation screenshots can be taken from a real session
 * without sending keystrokes to a window. Stops the emulator again after 40 seconds.
 */
export function runDemo(): void {
  const mode = process.env.RASTERKICK_DEMO;
  if (!mode) return;
  const exec = (id: string): Thenable<unknown> => vscode.commands.executeCommand(id);
  void (async () => {
    for (let i = 0; i < 50 && !vscode.window.activeTextEditor; i++) await wait(200);
    await wait(1000);
    if (mode !== 'collapsed') await exec('workbench.view.extension.rasterkick');
    await exec(mode === 'run' ? 'rasterkick.buildAndRun' : 'rasterkick.build');
    if (mode === 'collapsed') await exec('workbench.action.closeSidebar');
    if (mode === 'run') {
      await wait(40_000);
      await exec('rasterkick.stopEmulator');
    }
  })();
}
