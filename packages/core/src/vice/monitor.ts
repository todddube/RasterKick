/**
 * Low-level VICE binary monitor client: one TCP connection, request/response matching by
 * request id, and unsolicited events. No debugger state here; see ViceSession.
 */
import { EventEmitter } from 'node:events';
import { connect, type Socket } from 'node:net';
import { Cmd, encodeRequest, ERROR_TEXT, EVENT_ID, FrameDecoder, type Frame } from './protocol';

export class ViceMonitorError extends Error {
  constructor(
    readonly command: number,
    readonly code: number,
  ) {
    super(
      `VICE monitor command 0x${command.toString(16)} failed: ${ERROR_TEXT[code] ?? `error 0x${code.toString(16)}`}`,
    );
  }
}

export interface ViceResponse {
  /** The frame whose type matches the command. */
  /** The reply. Its type is usually the command, but not always: checkpoint set answers 0x11. */
  readonly frame: Frame;
  /** Frames with the same request id that came before it (the 0x11 items of a checkpoint list). */
  readonly extra: readonly Frame[];
}

interface Pending {
  readonly command: number;
  readonly extra: Frame[];
  readonly ok: (r: ViceResponse) => void;
  readonly fail: (e: Error) => void;
  readonly timer: NodeJS.Timeout;
}

export interface ViceMonitorEvents {
  /** Unsolicited frame (request id 0xffffffff): stopped, resumed, jam, registers, checkpoint. */
  event: [Frame];
  close: [];
}

export interface ConnectOptions {
  readonly host?: string;
  readonly port: number;
  /** Total time to keep retrying while VICE starts up. */
  readonly timeoutMs?: number;
  /** Per-request timeout. */
  readonly requestTimeoutMs?: number;
  /** Protocol trace (requests and frames), for debugging the adapter. */
  readonly trace?: (line: string) => void;
}

/** Commands that answer with several frames, ending with one of the command's own type. */
const MULTI_FRAME = new Set<number>([Cmd.checkpointList]);

export class ViceMonitor extends EventEmitter<ViceMonitorEvents> {
  private readonly decoder = new FrameDecoder();
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private closed = false;

  private constructor(
    private readonly socket: Socket,
    private readonly requestTimeoutMs: number,
    private readonly trace?: (line: string) => void,
  ) {
    super();
    socket.on('data', (chunk: Buffer) => {
      let frames: Frame[];
      try {
        frames = this.decoder.push(chunk);
      } catch (e) {
        this.shutdown(e as Error);
        return;
      }
      for (const f of frames) this.dispatch(f);
    });
    socket.on('close', () => this.shutdown(new Error('VICE closed the monitor connection')));
    socket.on('error', (e) => this.shutdown(e));
  }

  /** Connects, retrying until VICE is listening (it opens the port a moment after start). */
  static async connect(opts: ConnectOptions): Promise<ViceMonitor> {
    const host = opts.host ?? '127.0.0.1';
    const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
    let delay = 50;
    for (;;) {
      try {
        const socket = await new Promise<Socket>((ok, fail) => {
          const s = connect({ host, port: opts.port });
          s.once('connect', () => {
            s.removeListener('error', fail);
            ok(s);
          });
          s.once('error', fail);
        });
        socket.setNoDelay(true);
        return new ViceMonitor(socket, opts.requestTimeoutMs ?? 5_000, opts.trace);
      } catch (e) {
        if (Date.now() + delay > deadline) {
          throw new Error(
            `Could not connect to the VICE binary monitor on ${host}:${opts.port}: ${(e as Error).message}`,
            { cause: e },
          );
        }
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 500);
      }
    }
  }

  get isClosed(): boolean {
    return this.closed;
  }

  request(command: number, body?: Uint8Array, timeoutMs = this.requestTimeoutMs): Promise<ViceResponse> {
    if (this.closed) return Promise.reject(new Error('VICE monitor connection is closed'));
    const id = this.nextId++;
    if (this.nextId >= EVENT_ID) this.nextId = 1;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        fail(new Error(`VICE monitor command 0x${command.toString(16)} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { command, extra: [], ok, fail, timer });
      this.trace?.(`-> ${hex(command)} #${id} ${Buffer.from(body ?? []).toString('hex')}`);
      this.socket.write(encodeRequest(id, command, body));
    });
  }

  private dispatch(frame: Frame): void {
    this.trace?.(
      `<- ${hex(frame.type)} ${frame.requestId === EVENT_ID ? 'event' : `#${frame.requestId}`}` +
        `${frame.error ? ` error ${hex(frame.error)}` : ''} ${frame.body.subarray(0, 24).toString('hex')}`,
    );
    if (frame.requestId === EVENT_ID) {
      this.emit('event', frame);
      return;
    }
    const p = this.pending.get(frame.requestId);
    if (!p) return; // a reply to a request that already timed out
    if (frame.error !== 0) {
      this.settle(frame.requestId, p);
      p.fail(new ViceMonitorError(p.command, frame.error));
      return;
    }
    if (MULTI_FRAME.has(p.command) && frame.type !== p.command) {
      p.extra.push(frame);
      return;
    }
    this.settle(frame.requestId, p);
    p.ok({ frame, extra: p.extra });
  }

  private settle(id: number, p: Pending): void {
    clearTimeout(p.timer);
    this.pending.delete(id);
  }

  private shutdown(reason: Error): void {
    if (this.closed) return;
    this.closed = true;
    for (const [id, p] of this.pending) {
      this.settle(id, p);
      p.fail(reason);
    }
    this.socket.destroy();
    this.emit('close');
  }

  /** Closes the connection; VICE keeps running (resume it first if it is stopped). */
  close(): void {
    this.shutdown(new Error('closed'));
  }
}

function hex(n: number): string {
  return `0x${n.toString(16).padStart(2, '0')}`;
}

export { Cmd };
