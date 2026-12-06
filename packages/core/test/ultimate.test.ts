import { createSocket } from 'node:dgram';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverUltimates, UltimateClient, UltimateError } from '../src';

interface Seen {
  method: string;
  url: string;
  password?: string;
  type?: string;
  body: Buffer;
}

let server: Server | undefined;
afterEach(() => server?.close());

/** A fake Ultimate: REST on a random port. */
async function fakeUltimate(
  opts: { password?: string; status?: number } = {},
): Promise<{ host: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  server = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({
        method: req.method ?? '',
        url: req.url ?? '',
        password: req.headers['x-password'] as string | undefined,
        type: req.headers['content-type'],
        body: Buffer.concat(chunks),
      });
      if (opts.password && req.headers['x-password'] !== opts.password) return res.writeHead(403).end();
      if (opts.status) return res.writeHead(opts.status).end('nope');
      if (req.url === '/v1/info') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({ product: 'Ultimate-IIp', firmware_version: '3.14', hostname: 'c64u' }),
        );
      }
      if (req.url?.startsWith('/v1/runners:')) return res.writeHead(203).end('{}');
      if (req.url === '/v1/machine:reset' && req.method === 'PUT') return res.writeHead(200).end('{}');
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return { host: `127.0.0.1:${(server!.address() as AddressInfo).port}`, seen };
}

const PRG = new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e]);

describe('UltimateClient', () => {
  it('reads the device info and sends a program to run (203 counts as success)', async () => {
    const { host, seen } = await fakeUltimate();
    const u = new UltimateClient({ host });
    expect(await u.info()).toMatchObject({ product: 'Ultimate-IIp', hostname: 'c64u' });
    await u.sendPrg(PRG);
    await u.sendPrg(PRG, false);
    await u.reset();
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      'GET /v1/info',
      'POST /v1/runners:run_prg',
      'POST /v1/runners:load_prg',
      'PUT /v1/machine:reset',
    ]);
    expect(seen[1]).toMatchObject({ type: 'application/octet-stream' });
    expect([...seen[1]!.body]).toEqual([...PRG]);
  });

  it('sends the password and explains a refusal', async () => {
    const { host, seen } = await fakeUltimate({ password: 'retro' });
    await new UltimateClient({ host, password: 'retro' }).sendPrg(PRG);
    expect(seen[0]?.password).toBe('retro');
    await expect(new UltimateClient({ host }).info()).rejects.toThrow(/has a network password/);
    await expect(new UltimateClient({ host, password: 'x' }).info()).rejects.toThrow(/refused the password/);
  });

  it('explains old firmware and unreachable devices', async () => {
    const { host } = await fakeUltimate({ status: 404 });
    await expect(new UltimateClient({ host }).info()).rejects.toThrow(/firmware to 3.11/);
    const err = await new UltimateClient({ host: '127.0.0.1:1', timeoutMs: 2000 })
      .info()
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UltimateError);
    expect((err as Error).message).toMatch(/Cannot reach|No answer/);
  });
});

describe('discoverUltimates', () => {
  it('collects JSON ident replies', async () => {
    const responder = createSocket('udp4');
    responder.on('message', (msg, r) => {
      if (msg.toString() === 'json')
        responder.send(JSON.stringify({ product: 'Ultimate-64-Elite', hostname: 'u64' }), r.port, r.address);
    });
    await new Promise<void>((r) => responder.bind(0, '127.0.0.1', r));
    const found = await discoverUltimates({
      address: '127.0.0.1',
      port: responder.address().port,
      timeoutMs: 400,
    });
    responder.close();
    expect(found).toEqual([
      { address: '127.0.0.1', info: { product: 'Ultimate-64-Elite', hostname: 'u64' } },
    ]);
  });
});
