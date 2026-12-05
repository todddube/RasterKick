/**
 * RasterKick MCP server (stdio). Started by an agent (Claude Code, Copilot, OpenCode, …) or by
 * VS Code itself through the MCP server definition provider.
 *
 * Every tool call goes to the running VS Code window through the local bridge when there is
 * one, so the agent uses the human's settings and the build updates the Problems panel. With
 * no window open it falls back to "headless" mode: the same core code, tools found through
 * C64_* variables, the c64-agent-kit config and the usual install locations.
 *
 * Tools are read-only or only write build output (bin/); see spec/04-ai-agents.md §3 and §6.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { connect, type Socket } from 'node:net';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import {
  buildReport,
  defaultDiscoverContext,
  detectProject,
  findBridge,
  findCandidates,
  readSharedConfigSync,
  runBuild,
  type BridgeDiscovery,
  type BridgeResponse,
  type ProjectReport,
  type ToolKey,
} from '@rasterkick/core';

declare const RASTERKICK_VERSION: string;

const cwd = process.env.RASTERKICK_PROJECT ?? process.cwd();

// ── bridge client ───────────────────────────────────────────────────────────────────────

class BridgeClient {
  private socket: Socket | undefined;
  private nextId = 1;
  private buffer = '';
  private readonly pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();

  constructor(private readonly discovery: BridgeDiscovery) {}

  private async open(): Promise<Socket> {
    if (this.socket && !this.socket.destroyed) return this.socket;
    const socket = connect(this.discovery.socket);
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      for (let nl = this.buffer.indexOf('\n'); nl >= 0; nl = this.buffer.indexOf('\n')) {
        const msg = JSON.parse(this.buffer.slice(0, nl)) as BridgeResponse;
        this.buffer = this.buffer.slice(nl + 1);
        const waiter = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if ('error' in msg) waiter?.fail(new Error(msg.error.message));
        else waiter?.ok(msg.result);
      }
    });
    const closed = (): void => {
      for (const w of this.pending.values()) w.fail(new Error('VS Code closed the connection'));
      this.pending.clear();
      this.socket = undefined;
    };
    socket.on('close', closed);
    socket.on('error', closed);
    await new Promise<void>((ok, fail) => {
      socket.once('connect', ok);
      socket.once('error', fail);
    });
    this.socket = socket;
    await this.send('hello', {}, this.discovery.token);
    return socket;
  }

  private send(method: string, params: Record<string, unknown>, token?: string): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((ok, fail) => {
      this.pending.set(id, { ok, fail });
      this.socket?.write(`${JSON.stringify({ id, method, params, token })}\n`);
    });
  }

  async call(method: string, params: Record<string, unknown>): Promise<unknown> {
    await this.open();
    return this.send(method, params);
  }
}

let bridge: BridgeClient | undefined;
function bridgeClient(): BridgeClient | undefined {
  if (bridge) return bridge;
  const d = findBridge(cwd);
  if (d) bridge = new BridgeClient(d);
  return bridge;
}

/** Runs a tool through VS Code when possible, else headless. */
async function viaBridgeOr<T>(
  method: string,
  params: Record<string, unknown>,
  headless: () => Promise<T>,
): Promise<unknown> {
  const client = bridgeClient();
  if (client) {
    try {
      return await client.call(method, params);
    } catch (e) {
      // VS Code went away between discovery and the call: fall back, but say so.
      bridge = undefined;
      const result = await headless();
      return {
        ...(result as object),
        note: `VS Code bridge unavailable (${(e as Error).message}); ran headless.`,
      };
    }
  }
  return headless();
}

// ── headless implementations ────────────────────────────────────────────────────────────

function headlessProject(file: string | undefined) {
  // Without an explicit file, detect from the working directory (main.asm, <dir>.asm, only .asm).
  const probe = file ? (isAbsolute(file) ? file : resolve(cwd, file)) : join(cwd, '.rasterkick-probe.asm');
  const project = detectProject(probe, {});
  if (!file && project.mainReason === 'active-file') {
    throw new Error(`No main source found in ${cwd}: pass "file" (any .asm file of the project).`);
  }
  return project;
}

function headlessTool(key: ToolKey): string | undefined {
  return findCandidates(key, defaultDiscoverContext({}, readSharedConfigSync()))[0]?.path;
}

async function headlessProjectInfo(file: string | undefined): Promise<ProjectReport> {
  const project = headlessProject(file);
  const tools: Record<string, { path: string; source: string } | null> = {};
  for (const key of ['java', 'kickass_jar', 'x64sc', 'retrodebugger'] as ToolKey[]) {
    const c = findCandidates(key, defaultDiscoverContext({}, readSharedConfigSync()))[0];
    tools[key] = c ? { path: c.path, source: c.source } : null;
  }
  const video = project.config?.video ?? (process.env.C64_VIDEO === 'pal' ? 'pal' : 'ntsc');
  return {
    dir: project.dir,
    main: project.main,
    mainReason: project.mainReason,
    ambiguous: project.ambiguous,
    projectFile: project.configPath ?? null,
    outDir: resolve(project.dir, project.config?.outDir ?? 'bin'),
    video,
    runTarget: project.config?.run?.target ?? 'vice',
    tools,
    via: 'headless',
  };
}

async function headlessBuild(file: string | undefined) {
  const project = headlessProject(file);
  const java = headlessTool('java');
  const jar = headlessTool('kickass_jar');
  if (!java || !jar) {
    throw new Error(
      `${!java ? 'Java' : 'KickAss.jar'} not found. Set C64_${!java ? 'JAVA' : 'KICKASS_JAR'}, or open the project in VS Code and run RasterKick: Doctor.`,
    );
  }
  const result = await runBuild({
    java,
    kickassJar: jar,
    projectDir: project.dir,
    main: project.main,
    outDir: project.config?.outDir ?? 'bin',
    debugArtifacts: true,
    libdirs: project.config?.libdirs,
    defines: project.config?.defines,
    extraArgs: project.config?.kickassArgs,
  });
  return { ...buildReport(project.main, result), via: 'headless' };
}

// ── MCP server ──────────────────────────────────────────────────────────────────────────

const server = new McpServer(
  { name: 'rasterkick', title: 'RasterKick (C64 Kick Assembler)', version: RASTERKICK_VERSION },
  {
    instructions:
      'Tools for Commodore 64 development with Kick Assembler. Use rk_build after editing .asm files and fix ' +
      'every problem it reports (file, line, column are 1-based). Projects target NTSC first (17095 cycles/frame) ' +
      'unless rk_project_info says video is "pal". When VS Code is open these tools act on the same window the ' +
      'user is looking at: a build updates their Problems panel.',
  },
);

const fileArg = {
  file: z
    .string()
    .optional()
    .describe(
      'Any .asm file of the project (absolute, or relative to the working directory). Default: the file open in VS Code, else the project in the working directory.',
    ),
};

function text(result: unknown): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
}

function failure(e: unknown): { content: { type: 'text'; text: string }[]; isError: true } {
  return { content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true };
}

server.registerTool(
  'rk_project_info',
  {
    title: 'C64 project info',
    description:
      'Describe the Kick Assembler project: directory, main source file (and how it was chosen), output directory, ' +
      'video standard (ntsc/pal), run target, and which tools (Java, KickAss.jar, VICE, RetroDebugger) were found.',
    inputSchema: fileArg,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ file }) => {
    try {
      return text(await viaBridgeOr('rk_project_info', { file }, () => headlessProjectInfo(file)));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  'rk_build',
  {
    title: 'Build with Kick Assembler',
    description:
      'Assemble the project with Kick Assembler. Returns ok, structured problems (file, line, column, endLine, ' +
      'endColumn, message; errors in imported files included), the .prg/.dbg/.vs paths, the memory map and any ' +
      '.print output. Writes only to the project output directory.',
    inputSchema: fileArg,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ file }) => {
    try {
      return text(await viaBridgeOr('rk_build', { file }, () => headlessBuild(file)));
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  'rk_diagnostics',
  {
    title: 'Current Kick Assembler problems',
    description:
      'The Kick Assembler problems VS Code currently shows in its Problems panel (optionally for one file). ' +
      'Without VS Code this runs a fresh build and returns its problems.',
    inputSchema: fileArg,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ file }) => {
    try {
      return text(
        await viaBridgeOr('rk_diagnostics', { file }, async () => {
          const b = await headlessBuild(file);
          return { problems: b.problems, via: 'headless (fresh build)' };
        }),
      );
    } catch (e) {
      return failure(e);
    }
  },
);

await server.connect(new StdioServerTransport());
