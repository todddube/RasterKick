import * as vscode from 'vscode';
import { isAbsolute, resolve } from 'node:path';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';
import { strings } from '../config';
import type { Toolchain } from '../toolchain';

/** Settings for the language server (mirrors ServerSettings in packages/language-server). */
function serverSettings(toolchain: Toolchain, cacheDir: string): Record<string, unknown> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  return {
    java: toolchain.find('java')?.path,
    kickassJar: toolchain.find('kickass_jar')?.path,
    libdirs: strings('kickass.libdirs').map((d) => (isAbsolute(d) ? d : resolve(root, d))),
    cacheDir,
  };
}

/** Starts the Kick Assembler language server (dist/server.js) over IPC. */
export async function startLanguageClient(
  context: vscode.ExtensionContext,
  toolchain: Toolchain,
): Promise<LanguageClient> {
  const module = vscode.Uri.joinPath(context.extensionUri, 'dist', 'server.js').fsPath;
  const serverOptions: ServerOptions = {
    run: { module, transport: TransportKind.ipc },
    debug: { module, transport: TransportKind.ipc, options: { execArgv: ['--nolazy', '--inspect=6019'] } },
  };
  const cacheDir = context.globalStorageUri.fsPath;
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: 'file', language: 'kickass' }],
    initializationOptions: serverSettings(toolchain, cacheDir),
    outputChannelName: 'RasterKick Language Server',
  };
  const client = new LanguageClient('rasterkick', 'RasterKick Kick Assembler', serverOptions, clientOptions);
  await client.start();
  context.subscriptions.push(
    client,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('rasterkick')) {
        void client.sendNotification('rasterkick/settings', serverSettings(toolchain, cacheDir));
      }
    }),
  );
  return client;
}
