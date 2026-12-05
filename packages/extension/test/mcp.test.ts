/**
 * End-to-end tests of the RasterKick MCP server (dist/mcp.mjs) with the real MCP SDK client:
 * headless mode, and forwarding to a (fake) VS Code bridge. Run `npm run build` first.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { BRIDGE_PROTOCOL, discoveryPath } from '@rasterkick/core';

const here = dirname(fileURLToPath(import.meta.url));
const SERVER = join(here, '..', 'dist', 'mcp.mjs');
const FIXTURES = join(here, 'fixtures');
const JAR = process.env.C64_KICKASS_JAR ?? '/Applications/KickAssembler/KickAss.jar';

const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

/** Starts the server with a private config dir, so a running VS Code cannot interfere. */
async function start(
  cwd: string,
  configHome: string,
  extraEnv: Record<string, string> = {},
): Promise<Client> {
  const client = new Client({ name: 'rasterkick-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [SERVER],
      cwd,
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        XDG_CONFIG_HOME: configHome,
        APPDATA: configHome,
        ...extraEnv,
      },
      stderr: 'pipe',
    }),
  );
  clients.push(client);
  return client;
}

function json(result: unknown): Record<string, unknown> {
  const content = (result as { content: { type: string; text: string }[] }).content;
  return JSON.parse(content[0]?.text ?? '{}') as Record<string, unknown>;
}

describe.skipIf(!existsSync(SERVER))('RasterKick MCP server', () => {
  it('lists the M1 tools with read-only hints', async () => {
    const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['rk_build', 'rk_diagnostics', 'rk_project_info']);
    expect(tools.find((t) => t.name === 'rk_project_info')?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === 'rk_build')?.annotations?.destructiveHint).toBe(false);
  });

  it('rk_project_info works headless from the working directory', async () => {
    const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')));
    const info = json(await client.callTool({ name: 'rk_project_info', arguments: {} }));
    expect(info).toMatchObject({
      main: join(FIXTURES, 'hello.asm'),
      mainReason: 'only-asm',
      video: 'ntsc',
      via: 'headless',
    });
  });

  it.skipIf(!existsSync(JAR))(
    'rk_build headless: success, then structured problems',
    async () => {
      const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')), { C64_KICKASS_JAR: JAR });
      const ok = json(await client.callTool({ name: 'rk_build', arguments: {} }));
      expect(ok).toMatchObject({ ok: true, via: 'headless' });
      expect(String(ok.prg)).toMatch(/hello\.prg$/);

      const bad = json(await client.callTool({ name: 'rk_build', arguments: { file: 'broken/broken.asm' } }));
      expect(bad.ok).toBe(false);
      expect(bad.problems).toEqual([
        expect.objectContaining({
          line: 5,
          message: "Unknown symbol 'nowhere'",
          file: join(FIXTURES, 'broken', 'broken.asm'),
        }),
      ]);
    },
    60_000,
  );

  it('forwards tool calls to the VS Code bridge with its token', async () => {
    const configHome = mkdtempSync(join(tmpdir(), 'rk-cfg-'));
    const socket =
      process.platform === 'win32' ? `\\\\.\\pipe\\rk-test-${process.pid}` : join(configHome, 'b.sock');
    const token = 'secret-token';
    const seen: { method: string; params: unknown }[] = [];
    const server = createServer((s) => {
      s.setEncoding('utf8');
      let buf = '';
      s.on('data', (chunk: string) => {
        buf += chunk;
        for (let nl = buf.indexOf('\n'); nl >= 0; nl = buf.indexOf('\n')) {
          const req = JSON.parse(buf.slice(0, nl)) as {
            id: number;
            method: string;
            params: unknown;
            token?: string;
          };
          buf = buf.slice(nl + 1);
          if (req.method === 'hello') {
            s.write(
              `${JSON.stringify(req.token === token ? { id: req.id, result: {} } : { id: req.id, error: { message: 'unauthorized' } })}\n`,
            );
            continue;
          }
          seen.push({ method: req.method, params: req.params });
          s.write(
            `${JSON.stringify({ id: req.id, result: { ok: true, via: 'fake-vscode', echo: req.params } })}\n`,
          );
        }
      });
    });
    await new Promise<void>((r) => server.listen(socket, r));
    try {
      const disc = discoveryPath(FIXTURES, join(configHome, 'rasterkick'));
      mkdirSync(dirname(disc), { recursive: true });
      writeFileSync(
        disc,
        JSON.stringify({
          protocol: BRIDGE_PROTOCOL,
          socket,
          token,
          pid: process.pid,
          folders: [FIXTURES],
          extensionVersion: 't',
        }),
      );

      const client = await start(FIXTURES, configHome);
      const r = json(await client.callTool({ name: 'rk_build', arguments: { file: 'hello.asm' } }));
      expect(r).toMatchObject({ ok: true, via: 'fake-vscode', echo: { file: 'hello.asm' } });
      expect(seen).toEqual([{ method: 'rk_build', params: { file: 'hello.asm' } }]);
    } finally {
      server.close();
    }
  });
});
