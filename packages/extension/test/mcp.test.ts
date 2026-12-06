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
  it('lists the tools with read-only hints on everything that only reads', async () => {
    const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'rk_breakpoint',
      'rk_build',
      'rk_continue',
      'rk_debug_start',
      'rk_debug_state',
      'rk_deploy_ultimate',
      'rk_diagnostics',
      'rk_disassemble',
      'rk_explain_opcode',
      'rk_hw_reference',
      'rk_measure',
      'rk_memory_map',
      'rk_pause',
      'rk_peek',
      'rk_project_info',
      'rk_run_until',
      'rk_screenshot',
      'rk_step',
      'rk_symbols',
      'rk_type',
      'rk_vic_state',
    ]);
    const readOnly = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name);
    expect(readOnly).toEqual(
      expect.arrayContaining(['rk_project_info', 'rk_symbols', 'rk_memory_map', 'rk_debug_state', 'rk_peek']),
    );
    for (const changer of [
      'rk_breakpoint',
      'rk_step',
      'rk_continue',
      'rk_debug_start',
      'rk_deploy_ultimate',
    ]) {
      expect(readOnly).not.toContain(changer);
    }
  });

  it('answers hardware, opcode and symbol questions headless, and serves reference resources', async () => {
    const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')));
    const hw = (await client.callTool({ name: 'rk_hw_reference', arguments: { query: '$d020' } })) as {
      content: { text: string }[];
    };
    expect(JSON.parse(hw.content[0]!.text)[0]).toMatchObject({
      name: 'EXTCOL',
      chip: 'VIC-II',
      address: '$D020',
    });
    expect(
      json(await client.callTool({ name: 'rk_explain_opcode', arguments: { query: 'jsr' } })),
    ).toMatchObject({
      mnemonic: 'JSR',
      modes: [{ opcode: '$20', cycles: '6' }],
    });
    const sym = json(await client.callTool({ name: 'rk_symbols', arguments: { name: 'sub' } }));
    expect(sym).toMatchObject({ definitions: [{ kind: 'label', line: 10 }], referenceCount: 1 });
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toEqual(
      expect.arrayContaining(['rasterkick://hardware/vic-ii', 'rasterkick://hardware/opcodes']),
    );
    const sid = await client.readResource({ uri: 'rasterkick://hardware/sid' });
    expect((sid.contents[0] as { text: string }).text).toContain('SIGVOL');
  });

  it('explains that debug tools need VS Code when there is no window', async () => {
    const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')));
    const r = (await client.callTool({ name: 'rk_debug_state', arguments: {} })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toMatch(/needs VS Code open/);
  });

  it.skipIf(!existsSync(JAR))(
    'rk_memory_map reads the last build',
    async () => {
      const client = await start(FIXTURES, mkdtempSync(join(tmpdir(), 'rk-cfg-')), { C64_KICKASS_JAR: JAR });
      await client.callTool({ name: 'rk_build', arguments: {} });
      const map = json(await client.callTool({ name: 'rk_memory_map', arguments: {} }));
      expect(map.totalBytes).toBeGreaterThan(0);
      expect(map.blocks).toEqual(expect.arrayContaining([expect.objectContaining({ drive: true })]));
    },
    60_000,
  );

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
