/**
 * Ultimate 64 / Ultimate II+ (1541 Ultimate firmware) network client (spec F1).
 *
 * REST API (firmware ≥ 3.11; `X-Password` header from 3.12 when a network password is set):
 *   GET  /v1/info                         product, firmware, hostname
 *   POST /v1/runners:run_prg              body = the .prg: load and RUN
 *   POST /v1/runners:load_prg             body = the .prg: load only
 *   PUT  /v1/machine:reset
 * Some calls answer 203 (accepted, with a note): treated as success.
 *
 * Discovery: the "Ultimate Ident Service" answers a UDP datagram "json" on port 64 with a
 * JSON description of the device (product, firmware, hostname). Broadcast to find them all.
 */
import { createSocket } from 'node:dgram';

export interface UltimateInfo {
  readonly product?: string;
  readonly firmware_version?: string;
  readonly fpga_version?: string;
  readonly core_version?: string;
  readonly hostname?: string;
  readonly unique_id?: string;
  readonly [key: string]: unknown;
}

export class UltimateError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

export interface UltimateOptions {
  readonly host: string;
  readonly password?: string;
  readonly timeoutMs?: number;
  /** For tests. */
  readonly fetch?: Fetch;
}

export class UltimateClient {
  private readonly base: string;
  private readonly fetch: Fetch;

  constructor(private readonly opts: UltimateOptions) {
    const host = opts.host.trim().replace(/\/+$/, '');
    this.base = /^https?:\/\//i.test(host) ? host : `http://${host}`;
    this.fetch = opts.fetch ?? fetch;
  }

  get url(): string {
    return this.base;
  }

  private async call(method: 'GET' | 'POST' | 'PUT', path: string, body?: Uint8Array): Promise<Response> {
    const headers: Record<string, string> = {};
    if (this.opts.password) headers['X-Password'] = this.opts.password;
    if (body) headers['Content-Type'] = 'application/octet-stream';
    let res: Response;
    try {
      res = await this.fetch(`${this.base}${path}`, {
        method,
        headers,
        ...(body ? { body } : {}),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 8_000),
      });
    } catch (e) {
      const cause = (e as { cause?: { code?: string } }).cause?.code ?? (e as Error).name;
      throw new UltimateError(
        cause === 'TimeoutError' || cause === 'AbortError'
          ? `No answer from the Ultimate at ${this.base} (is it on, and on this network?).`
          : `Cannot reach the Ultimate at ${this.base} (${cause}).`,
      );
    }
    if (res.status === 403) {
      throw new UltimateError(
        this.opts.password
          ? 'The Ultimate refused the password (RasterKick: Set Ultimate Password).'
          : 'The Ultimate has a network password: set it with RasterKick: Set Ultimate Password.',
        403,
      );
    }
    if (res.status === 404) {
      throw new UltimateError('This Ultimate has no REST API: update its firmware to 3.11 or later.', 404);
    }
    if (res.status !== 200 && res.status !== 203) {
      const text = await res.text().catch(() => '');
      throw new UltimateError(
        `The Ultimate answered ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
        res.status,
      );
    }
    return res;
  }

  async info(): Promise<UltimateInfo> {
    const res = await this.call('GET', '/v1/info');
    return (await res.json()) as UltimateInfo;
  }

  /** Sends a .prg (with its 2-byte load address) and runs it, or only loads it. */
  async sendPrg(prg: Uint8Array, run = true): Promise<void> {
    if (prg.length < 3) throw new UltimateError('The .prg is empty.');
    await this.call('POST', `/v1/runners:${run ? 'run_prg' : 'load_prg'}`, prg);
  }

  async reset(): Promise<void> {
    await this.call('PUT', '/v1/machine:reset');
  }
}

export interface DiscoveredUltimate {
  readonly address: string;
  readonly info: UltimateInfo;
}

/** Finds Ultimates on the local network (UDP broadcast "json" to port 64). */
export function discoverUltimates(
  opts: { timeoutMs?: number; address?: string; port?: number } = {},
): Promise<DiscoveredUltimate[]> {
  return new Promise((resolve) => {
    const found = new Map<string, DiscoveredUltimate>();
    const socket = createSocket('udp4');
    const finish = (): void => {
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve([...found.values()]);
    };
    socket.on('message', (msg, rinfo) => {
      try {
        found.set(rinfo.address, {
          address: rinfo.address,
          info: JSON.parse(msg.toString('utf8')) as UltimateInfo,
        });
      } catch {
        // not a JSON ident reply
      }
    });
    socket.on('error', finish);
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
      } catch {
        // not allowed: unicast still works
      }
      socket.send('json', opts.port ?? 64, opts.address ?? '255.255.255.255', (err) => {
        if (err) finish();
      });
      setTimeout(finish, opts.timeoutMs ?? 1500);
    });
  });
}
