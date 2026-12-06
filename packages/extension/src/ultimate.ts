import * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { discoverUltimates, UltimateClient, UltimateError, type UltimateInfo } from '@rasterkick/core';
import type { BuildOutcome } from './build';
import { settings, updateSetting } from './config';

const SECRET = 'rasterkick.ultimate.password';

function describe(info: UltimateInfo): string {
  return [info.product, info.firmware_version ? `firmware ${info.firmware_version}` : '', info.hostname]
    .filter(Boolean)
    .join(' · ');
}

/** Send to Ultimate (spec F1): the built .prg goes to an Ultimate II+ / Ultimate 64 over the network. */
export class UltimateService {
  constructor(
    private readonly secrets: vscode.SecretStorage,
    private readonly output: vscode.OutputChannel,
  ) {}

  private async client(): Promise<UltimateClient | undefined> {
    let host = settings().get<string>('ultimate.host', '').trim();
    if (!host) host = (await this.chooseHost()) ?? '';
    if (!host) return undefined;
    return new UltimateClient({ host, password: (await this.secrets.get(SECRET)) || undefined });
  }

  /** Finds Ultimates on the network, or takes a typed address, and saves it. */
  async chooseHost(): Promise<string | undefined> {
    const found = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'RasterKick: looking for Ultimates on the network…',
      },
      () => discoverUltimates({ timeoutMs: 1500 }),
    );
    interface Item extends vscode.QuickPickItem {
      host?: string;
    }
    const items: Item[] = [
      ...found.map((f) => ({
        label: `$(device-desktop) ${f.info.hostname ?? f.address}`,
        description: f.address,
        detail: describe(f.info),
        host: f.info.hostname ? `${f.info.hostname}.local` : f.address,
      })),
      {
        label: '$(edit) Type an address…',
        detail: found.length
          ? 'A hostname (c64u.local) or an IP address'
          : 'None answered. Is it on, on this network, with the Ident service on (Network settings)? Type its address instead.',
      },
    ];
    const pick = await vscode.window.showQuickPick(items, { title: 'RasterKick: which Ultimate?' });
    if (!pick) return undefined;
    let host = pick.host;
    if (host && pick.description && !(await this.reachable(host))) host = pick.description; // .local not resolving: use the IP
    if (!host) {
      host = (
        await vscode.window.showInputBox({
          title: 'Ultimate address',
          prompt: 'Hostname or IP address, e.g. c64u.local or 192.168.1.64',
          value: settings().get<string>('ultimate.host', ''),
        })
      )?.trim();
    }
    if (!host) return undefined;
    await updateSetting('ultimate.host', host);
    return host;
  }

  private async reachable(host: string): Promise<boolean> {
    try {
      await new UltimateClient({ host, timeoutMs: 2000 }).info();
      return true;
    } catch (e) {
      return e instanceof UltimateError && e.status === 403; // there, just password-protected
    }
  }

  async setPassword(): Promise<void> {
    const value = await vscode.window.showInputBox({
      title: 'Ultimate network password',
      prompt: 'Stored in VS Code’s secret storage. Leave empty to remove it.',
      password: true,
    });
    if (value === undefined) return;
    if (value) await this.secrets.store(SECRET, value);
    else await this.secrets.delete(SECRET);
    void vscode.window.showInformationMessage(
      `RasterKick: Ultimate password ${value ? 'saved' : 'removed'}.`,
    );
  }

  async testConnection(): Promise<void> {
    const u = await this.client();
    if (!u) return;
    try {
      const info = await u.info();
      void vscode.window.showInformationMessage(`RasterKick: connected to ${describe(info)} at ${u.url}.`);
    } catch (e) {
      void vscode.window.showErrorMessage(`RasterKick: ${(e as Error).message}`);
    }
  }

  /** Sends the build's .prg; runs it unless `rasterkick.ultimate.runAfterUpload` is off. */
  async send(outcome: BuildOutcome): Promise<boolean> {
    const prg = outcome.result.prg;
    if (!prg) throw new Error('the build produced no .prg file');
    const u = await this.client();
    if (!u) return false;
    const run = settings().get<boolean>('ultimate.runAfterUpload', true);
    try {
      const bytes = await readFile(prg);
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Window,
          title: `$(sync~spin) Sending ${basename(prg)} to the Ultimate`,
        },
        () => u.sendPrg(bytes, run),
      );
      this.output.appendLine(
        `▶ Ultimate ${u.url}: ${run ? 'running' : 'loaded'} ${prg} (${bytes.length} bytes)`,
      );
      void vscode.window.setStatusBarMessage(
        `$(check) ${basename(prg)} ${run ? 'running' : 'loaded'} on the Ultimate`,
        4000,
      );
      return true;
    } catch (e) {
      const action = e instanceof UltimateError && e.status === 403 ? 'Set Password' : 'Choose Ultimate';
      const pick = await vscode.window.showErrorMessage(`RasterKick: ${(e as Error).message}`, action);
      if (pick === 'Set Password') await this.setPassword();
      else if (pick === 'Choose Ultimate') await this.chooseHost();
      return false;
    }
  }
}
