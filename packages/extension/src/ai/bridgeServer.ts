import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import {
  BRIDGE_PROTOCOL,
  buildReport,
  discoveryPath,
  type BridgeDiscovery,
  type BridgeRequest,
  type BridgeResponse,
  type ProjectReport,
  type ToolKey,
} from '@rasterkick/core';
import type { BuildService } from '../build';
import {
  activeSourceFile,
  projectOutDir,
  projectRunTarget,
  projectVideo,
  resolveProjectQuiet,
} from '../project';
import type { Toolchain } from '../toolchain';
import type { AgentLog } from './agentLog';
import type { UltimateService } from '../ultimate';
import type { DebugTools } from './debugTools';

const TOOLS: readonly ToolKey[] = ['java', 'kickass_jar', 'x64sc', 'retrodebugger'];

/**
 * The VS Code side of the agent bridge (see core/ai/bridge.ts). Tool calls from the RasterKick
 * MCP server run here, through the same services as the commands: a build an agent starts
 * updates the Problems panel the human is looking at.
 */
export class BridgeServer implements vscode.Disposable {
  private server: Server | undefined;
  private readonly token = randomBytes(24).toString('hex');
  private readonly socketPath =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\rasterkick-${process.pid}-${randomBytes(4).toString('hex')}`
      : join(tmpdir(), `rasterkick-${process.pid}-${randomBytes(4).toString('hex')}.sock`);
  private readonly discoveryFiles = new Set<string>();
  private readonly folderListener: vscode.Disposable;

  constructor(
    private readonly version: string,
    private readonly builds: BuildService,
    private readonly toolchain: Toolchain,
    private readonly log: AgentLog,
    private readonly debugTools: DebugTools,
    private readonly ultimate: UltimateService,
  ) {
    this.folderListener = vscode.workspace.onDidChangeWorkspaceFolders(() => this.writeDiscovery());
  }

  /** Discovery file for the first workspace folder; passed to servers VS Code launches itself. */
  get primaryDiscoveryFile(): string | undefined {
    return [...this.discoveryFiles][0];
  }

  async start(): Promise<void> {
    if (process.platform !== 'win32') rmSync(this.socketPath, { force: true });
    this.server = createServer((socket) => this.serve(socket));
    await new Promise<void>((ok, fail) => {
      this.server?.once('error', fail);
      this.server?.listen(this.socketPath, () => ok());
    });
    if (process.platform !== 'win32') chmodSync(this.socketPath, 0o600);
    this.writeDiscovery();
  }

  private writeDiscovery(): void {
    for (const f of this.discoveryFiles) rmSync(f, { force: true });
    this.discoveryFiles.clear();
    const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    const content: BridgeDiscovery = {
      protocol: BRIDGE_PROTOCOL,
      socket: this.socketPath,
      token: this.token,
      pid: process.pid,
      folders,
      extensionVersion: this.version,
    };
    for (const folder of folders) {
      const path = discoveryPath(folder);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, JSON.stringify(content, null, 2), { encoding: 'utf8', mode: 0o600 });
      this.discoveryFiles.add(path);
    }
  }

  private serve(socket: Socket): void {
    let authed = false;
    let buffer = '';
    socket.setEncoding('utf8');
    const send = (r: BridgeResponse): void => {
      socket.write(`${JSON.stringify(r)}\n`);
    };
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (let nl = buffer.indexOf('\n'); nl >= 0; nl = buffer.indexOf('\n')) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        let req: BridgeRequest;
        try {
          req = JSON.parse(line) as BridgeRequest;
        } catch {
          socket.destroy();
          return;
        }
        if (!authed) {
          if (req.method !== 'hello' || req.token !== this.token) {
            send({ id: req.id, error: { message: 'unauthorized' } });
            socket.destroy();
            return;
          }
          authed = true;
          send({ id: req.id, result: { protocol: BRIDGE_PROTOCOL, extensionVersion: this.version } });
          continue;
        }
        void this.handle(req).then(
          (result) => send({ id: req.id, result }),
          (e: unknown) =>
            send({ id: req.id, error: { message: e instanceof Error ? e.message : String(e) } }),
        );
      }
    });
    socket.on('error', () => socket.destroy());
  }

  private async handle(req: BridgeRequest): Promise<unknown> {
    const started = Date.now();
    const params = req.params ?? {};
    try {
      switch (req.method) {
        case 'rk_project_info':
          return this.projectInfo(params.file);
        case 'rk_build':
          return await this.build(params.file);
        case 'rk_diagnostics':
          return this.diagnostics(params.file);
        case 'rk_deploy_ultimate':
          return await this.deployUltimate(params.file);
        case 'rk_debug_state':
        case 'rk_peek':
        case 'rk_disassemble':
        case 'rk_breakpoint':
        case 'rk_step':
        case 'rk_continue':
        case 'rk_pause':
        case 'rk_run_until':
        case 'rk_measure':
        case 'rk_type':
        case 'rk_screenshot':
        case 'rk_vic_state':
        case 'rk_debug_start':
          return await this.debugTools.call(req.method, params);
        default:
          throw new Error(`unknown method ${req.method}`);
      }
    } finally {
      this.log.record(req.method, params, Date.now() - started);
    }
  }

  private fileUri(file: unknown): vscode.Uri | undefined {
    if (typeof file === 'string' && file.trim()) {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
      return vscode.Uri.file(isAbsolute(file) ? file : resolve(root, file));
    }
    return activeSourceFile();
  }

  private project(file: unknown) {
    const uri = this.fileUri(file);
    const project = uri ? resolveProjectQuiet(uri) : undefined;
    if (!project) {
      throw new Error(
        'No Kick Assembler project: pass "file" (any .asm file of the project), or open one in VS Code.',
      );
    }
    return project;
  }

  private projectInfo(file: unknown): ProjectReport {
    const project = this.project(file);
    const tools: Record<string, { path: string; source: string } | null> = {};
    for (const key of TOOLS) {
      const c = this.toolchain.find(key);
      tools[key] = c ? { path: c.path, source: c.source } : null;
    }
    return {
      dir: project.dir,
      main: project.main,
      mainReason: project.mainReason,
      ambiguous: project.ambiguous,
      projectFile: project.configPath ?? null,
      outDir: resolve(project.dir, projectOutDir(project)),
      video: projectVideo(project),
      runTarget: projectRunTarget(project),
      tools,
      via: 'vscode',
    };
  }

  private async build(file: unknown) {
    const project = this.project(file);
    const outcome = await this.builds.build(project);
    if (!outcome) throw new Error('The build could not start (a tool is missing: run RasterKick: Doctor).');
    return { ...buildReport(project.main, outcome.result), via: 'vscode' };
  }

  /** Real hardware: asked every time, whatever rasterkick.ai.allowWrites says (spec §6). */
  private async deployUltimate(file: unknown) {
    const project = this.project(file);
    const rel = vscode.workspace.asRelativePath(project.main);
    const pick = await vscode.window.showWarningMessage(
      `An AI agent wants to build ${rel} and send it to your Ultimate (real hardware).`,
      'Send',
      'Deny',
    );
    if (pick !== 'Send') throw new Error('The user declined sending to the Ultimate.');
    const outcome = await this.builds.build(project);
    if (!outcome) throw new Error('The build could not start (a tool is missing: run RasterKick: Doctor).');
    if (!outcome.result.ok) return { ...buildReport(project.main, outcome.result), sent: false };
    const sent = await this.ultimate.send(outcome);
    return {
      sent,
      prg: outcome.result.prg,
      ...(sent ? {} : { note: 'Not sent: see the message in VS Code.' }),
    };
  }

  private diagnostics(file: unknown) {
    const only = typeof file === 'string' && file.trim() ? this.fileUri(file)?.fsPath : undefined;
    const out: {
      file: string;
      line: number;
      column: number;
      severity: string;
      message: string;
      source: string;
    }[] = [];
    for (const [uri, list] of vscode.languages.getDiagnostics()) {
      if (only && uri.fsPath !== only) continue;
      for (const d of list) {
        if (d.source !== 'Kick Assembler') continue;
        out.push({
          file: uri.fsPath,
          line: d.range.start.line + 1,
          column: d.range.start.character + 1,
          severity: d.severity === vscode.DiagnosticSeverity.Error ? 'error' : 'warning',
          message: d.message,
          source: d.source,
        });
      }
    }
    return { problems: out, via: 'vscode' };
  }

  dispose(): void {
    this.folderListener.dispose();
    this.server?.close();
    for (const f of this.discoveryFiles) rmSync(f, { force: true });
    if (process.platform !== 'win32') rmSync(this.socketPath, { force: true });
  }
}
