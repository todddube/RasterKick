import * as vscode from 'vscode';
import { isAbsolute, resolve } from 'node:path';
import type { DebugProtocol } from '@vscode/debugprotocol';
import { settings } from '../config';
import { DEBUG_TYPE } from '../debug/debugProvider';
import { framePng, type AnyScreen } from '../views/c64View';
import type { AgentLog } from './agentLog';

interface StopState {
  stopped: boolean;
  reason?: string;
  description?: string;
}

/**
 * Follows RasterKick debug sessions through a DAP tracker: whether each is stopped and why,
 * so agents can wait for a stop, and so a CPU JAM can offer "✨ Why did it crash?".
 */
export class DebugWatcher implements vscode.Disposable {
  private readonly states = new Map<string, StopState>();
  /** Live RasterKick sessions, oldest first (activeDebugSession can lag behind a stop). */
  private readonly live: vscode.DebugSession[] = [];
  private readonly waiters = new Map<string, ((s: StopState) => void)[]>();
  private readonly disposables: vscode.Disposable[];
  private readonly crashEmitter = new vscode.EventEmitter<{
    session: vscode.DebugSession;
    description: string;
  }>();
  /** A RasterKick session stopped on a CPU JAM (an exception stop). */
  readonly onCrash = this.crashEmitter.event;

  constructor() {
    this.disposables = [
      vscode.debug.registerDebugAdapterTrackerFactory(DEBUG_TYPE, {
        createDebugAdapterTracker: (session) => ({
          onWillStopSession: () => this.forget(session.id),
          onExit: () => this.forget(session.id),
          onDidSendMessage: (m: DebugProtocol.ProtocolMessage) => {
            if (m.type !== 'event') return;
            const e = m as DebugProtocol.Event;
            if (e.event === 'stopped') {
              const body = (e as DebugProtocol.StoppedEvent).body;
              const state: StopState = {
                stopped: true,
                reason: body.reason,
                ...(body.description || body.text ? { description: body.description ?? body.text } : {}),
              };
              this.set(session.id, state);
              if (body.reason === 'exception') {
                this.crashEmitter.fire({
                  session,
                  description: state.description ?? 'The program stopped on an exception.',
                });
              }
            } else if (e.event === 'continued') {
              this.set(session.id, { stopped: false });
            }
          },
          onWillReceiveMessage: (m: DebugProtocol.ProtocolMessage) => {
            const r = m as DebugProtocol.Request;
            if (r.type === 'request' && ['continue', 'next', 'stepIn', 'stepOut'].includes(r.command)) {
              this.set(session.id, { stopped: false });
            }
          },
        }),
      }),
      vscode.debug.onDidStartDebugSession((s) => {
        if (s.type === DEBUG_TYPE) this.live.push(s);
      }),
      vscode.debug.onDidTerminateDebugSession((s) => this.forget(s.id)),
      this.crashEmitter,
      this.changeEmitter,
    ];
  }

  private forget(id: string): void {
    const i = this.live.findIndex((x) => x.id === id);
    if (i >= 0) this.live.splice(i, 1);
    this.states.delete(id);
    this.waiters.delete(id);
    this.changeEmitter.fire();
  }

  private readonly changeEmitter = new vscode.EventEmitter<void>();
  /** A RasterKick session stopped, continued, started or ended (views refresh on it). */
  readonly onDidChange = this.changeEmitter.event;

  private set(id: string, state: StopState): void {
    this.states.set(id, state);
    this.changeEmitter.fire();
    if (state.stopped) {
      const list = this.waiters.get(id) ?? [];
      this.waiters.delete(id);
      for (const w of list) w(state);
    }
  }

  /** The session agents act on: the focused RasterKick session, else the newest live one. */
  current(): vscode.DebugSession | undefined {
    const active = vscode.debug.activeDebugSession;
    if (active?.type === DEBUG_TYPE && this.live.some((s) => s.id === active.id)) return active;
    return this.live[this.live.length - 1];
  }

  state(session: vscode.DebugSession): StopState {
    return this.states.get(session.id) ?? { stopped: false };
  }

  /** Resolves on the next stop, or undefined after `timeoutMs`. */
  nextStop(session: vscode.DebugSession, timeoutMs: number): Promise<StopState | undefined> {
    return new Promise((ok) => {
      const timer = setTimeout(() => {
        this.waiters.set(
          session.id,
          (this.waiters.get(session.id) ?? []).filter((w) => w !== waiter),
        );
        ok(undefined);
      }, timeoutMs);
      const waiter = (s: StopState): void => {
        clearTimeout(timer);
        ok(s);
      };
      this.waiters.set(session.id, [...(this.waiters.get(session.id) ?? []), waiter]);
    });
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

const hex4 = (n: number): string => `$${n.toString(16).toUpperCase().padStart(4, '0')}`;

function parseAddress(text: string): number | undefined {
  const t = text.trim();
  const h = /^(?:\$|0x)([0-9a-f]{1,4})$/i.exec(t)?.[1];
  if (h) return parseInt(h, 16);
  if (/^\d{1,5}$/.test(t) && Number(t) <= 0xffff) return Number(t);
  return undefined;
}

/**
 * Debug tools for agents (spec/04-ai-agents.md §3.3), run in this window on the session the
 * user sees. Reads go straight through; changes (✎) pass the `rasterkick.ai.allowWrites` gate.
 */
export class DebugTools {
  private allowedForSession = false;

  constructor(
    private readonly watcher: DebugWatcher,
    private readonly log: AgentLog,
  ) {}

  // ── session and gate ─────────────────────────────────────────────────────────────────────

  private session(): vscode.DebugSession {
    const current = this.watcher.current();
    if (current) return current;
    throw new Error('No RasterKick debug session. Start one with F5 in VS Code, or call rk_debug_start.');
  }

  private stopped(session: vscode.DebugSession): void {
    if (!this.watcher.state(session).stopped) {
      throw new Error(
        'The program is running. Call rk_pause first (or wait for a breakpoint with rk_continue).',
      );
    }
  }

  /** ✎ tools: ask the user unless they allowed agent changes. */
  async gate(action: string): Promise<void> {
    const mode = settings().get<string>('ai.allowWrites', 'ask');
    if (mode === 'never')
      throw new Error(`The user does not allow agents to ${action} (rasterkick.ai.allowWrites = "never").`);
    if (mode === 'always' || this.allowedForSession) return;
    const pick = await vscode.window.showWarningMessage(
      `An AI agent wants to ${action}.`,
      'Allow',
      'Allow Until Restart',
      'Deny',
    );
    if (pick === 'Allow Until Restart') this.allowedForSession = true;
    if (pick !== 'Allow' && pick !== 'Allow Until Restart') {
      this.log.note(`denied: ${action}`);
      throw new Error(`The user declined: ${action}.`);
    }
  }

  // ── tools ────────────────────────────────────────────────────────────────────────────────

  async call(method: string, p: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'rk_debug_state':
        return this.state();
      case 'rk_peek':
        return this.peek(String(p.address ?? ''), typeof p.length === 'number' ? p.length : 16);
      case 'rk_disassemble':
        return this.disassemble(
          typeof p.address === 'string' ? p.address : undefined,
          typeof p.count === 'number' ? p.count : 16,
        );
      case 'rk_breakpoint':
        return this.breakpoint(p);
      case 'rk_step':
        return this.step(p.kind === 'into' ? 'into' : p.kind === 'out' ? 'out' : 'over');
      case 'rk_continue':
        return this.continue(typeof p.waitMs === 'number' ? p.waitMs : 3000);
      case 'rk_pause':
        return this.pause();
      case 'rk_run_until':
        return this.runUntil(p);
      case 'rk_measure':
        return this.measure(String(p.from ?? ''), String(p.to ?? ''));
      case 'rk_type':
        return this.type(String(p.text ?? ''));
      case 'rk_screenshot':
        return this.screenshot(p.full === true);
      case 'rk_vic_state':
        return this.vicState();
      case 'rk_debug_start':
        return this.start(typeof p.file === 'string' ? p.file : undefined, p.stopOnEntry === true);
      default:
        throw new Error(`unknown debug tool ${method}`);
    }
  }

  /** Everything an agent (or ✨ Why did it crash?) needs to know about the stop. */
  async state(explicit?: vscode.DebugSession): Promise<Record<string, unknown>> {
    const session = explicit ?? this.watcher.current();
    if (!session) return { active: false, hint: 'Start debugging with F5 or rk_debug_start.' };
    const st = this.watcher.state(session);
    if (!st.stopped) return { active: true, running: true };
    const trace = (await session.customRequest('stackTrace', {
      threadId: 1,
      levels: 12,
    })) as DebugProtocol.StackTraceResponse['body'];
    const frames = trace.stackFrames.map((f) => ({
      name: f.name,
      ...(f.source?.path ? { file: vscode.workspace.asRelativePath(f.source.path), line: f.line } : {}),
      address: f.instructionPointerReference,
    }));
    const scopes = (await session.customRequest('scopes', {
      frameId: 0,
    })) as DebugProtocol.ScopesResponse['body'];
    const regScope = scopes.scopes.find((s) => s.name === 'Registers');
    const registers: Record<string, string> = {};
    if (regScope) {
      const vars = (await session.customRequest('variables', {
        variablesReference: regScope.variablesReference,
      })) as DebugProtocol.VariablesResponse['body'];
      for (const v of vars.variables) registers[v.name] = v.value;
    }
    const pc = trace.stackFrames[0]?.instructionPointerReference;
    return {
      active: true,
      stopped: true,
      reason: st.reason,
      ...(st.description ? { description: st.description } : {}),
      location: frames[0],
      registers,
      callStack: frames,
      disassembly: pc ? await this.disassembleAt(session, pc, -4, 10) : [],
    };
  }

  private async disassembleAt(
    session: vscode.DebugSession,
    memoryReference: string,
    instructionOffset: number,
    count: number,
  ): Promise<string[]> {
    const r = (await session.customRequest('disassemble', {
      memoryReference,
      instructionOffset,
      instructionCount: count,
      resolveSymbols: true,
    })) as DebugProtocol.DisassembleResponse['body'];
    const here = parseInt(memoryReference, 16);
    return (r?.instructions ?? []).map((i) => {
      const at = parseInt(i.address, 16);
      const where = i.location?.path
        ? `  ; ${vscode.workspace.asRelativePath(i.location.path)}:${i.line}`
        : '';
      const label = i.symbol ? `${i.symbol}:  ` : '';
      return `${at === here ? '>' : ' '} ${hex4(at)}  ${(i.instructionBytes ?? '').padEnd(8)}  ${label}${i.instruction}${where}`;
    });
  }

  private async resolveAddress(session: vscode.DebugSession, text: string): Promise<number> {
    const n = parseAddress(text);
    if (n !== undefined) return n;
    const r = (await session.customRequest('evaluate', {
      expression: text,
      context: 'repl',
    })) as DebugProtocol.EvaluateResponse['body'];
    if (!r.memoryReference) throw new Error(`"${text}" is not an address or a label of this program.`);
    return parseInt(r.memoryReference, 16);
  }

  private async peek(address: string, length: number): Promise<unknown> {
    const session = this.session();
    this.stopped(session);
    const at = await this.resolveAddress(session, address);
    const r = (await session.customRequest('readMemory', {
      memoryReference: `0x${at.toString(16)}`,
      count: Math.min(256, Math.max(1, length)),
    })) as DebugProtocol.ReadMemoryResponse['body'];
    const bytes = [...Buffer.from(r?.data ?? '', 'base64')];
    const rows: string[] = [];
    for (let i = 0; i < bytes.length; i += 16) {
      rows.push(
        `${hex4(at + i)}: ${bytes
          .slice(i, i + 16)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(' ')}`,
      );
    }
    return { address: hex4(at), bytes, hex: rows };
  }

  private async disassemble(address: string | undefined, count: number): Promise<unknown> {
    const session = this.session();
    this.stopped(session);
    let ref: string;
    if (address) ref = `0x${(await this.resolveAddress(session, address)).toString(16)}`;
    else {
      const trace = (await session.customRequest('stackTrace', {
        threadId: 1,
        levels: 1,
      })) as DebugProtocol.StackTraceResponse['body'];
      ref = trace.stackFrames[0]?.instructionPointerReference ?? '0x0';
    }
    return { lines: await this.disassembleAt(session, ref, 0, Math.min(64, count)) };
  }

  /**
   * Runs until a label/address, a raster line, text on the screen, or a number of frames, then
   * stops: the agent's "run it and check" loop.
   */
  private async runUntil(p: Record<string, unknown>): Promise<unknown> {
    const session = this.session();
    const timeoutMs = typeof p.timeoutMs === 'number' ? p.timeoutMs : 10_000;
    const target =
      typeof p.label === 'string' && p.label
        ? `label ${p.label}`
        : typeof p.address === 'string' && p.address
          ? `address ${p.address}`
          : typeof p.rasterLine === 'number'
            ? `raster line ${p.rasterLine}`
            : typeof p.screenText === 'string' && p.screenText
              ? `"${p.screenText}" on the screen`
              : typeof p.frames === 'number'
                ? `${p.frames} frames`
                : undefined;
    if (!target) throw new Error('Pass one of: label, address, rasterLine, screenText, frames.');
    await this.gate(`run the program until ${target}`);
    if (p.label || p.address || typeof p.rasterLine === 'number') {
      const r = (await session.customRequest('rasterkick/runUntil', {
        address: p.label ?? p.address,
        rasterLine: p.rasterLine,
        timeoutMs,
      })) as { stopped: boolean };
      if (!r.stopped) return { reached: false, running: true, note: `Not reached within ${timeoutMs} ms.` };
      await this.watcher.nextStop(session, 1_000);
      return { reached: true, ...(await this.state(session)) };
    }
    if (this.watcher.state(session).stopped) await session.customRequest('continue', { threadId: 1 });
    let reached = false;
    if (typeof p.screenText === 'string') {
      const want = p.screenText.toUpperCase();
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        const v = (await session.customRequest('rasterkick/vic')) as { text: string[] };
        if (v.text.join('\n').toUpperCase().includes(want)) {
          reached = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    } else {
      // Frames: by time (NTSC ~60/s, PAL ~50/s); close enough to "let it run N frames".
      await new Promise((r) => setTimeout(r, Math.min(timeoutMs, ((p.frames as number) / 50) * 1000)));
      reached = true;
    }
    const stop = this.watcher.nextStop(session, 5_000);
    await session.customRequest('pause', { threadId: 1 });
    await stop;
    return { reached, ...(await this.state(session)) };
  }

  private async measure(from: string, to: string): Promise<unknown> {
    const session = this.session();
    await this.gate(`run the program to measure the cycles from ${from} to ${to}`);
    return session.customRequest('rasterkick/measure', { from, to });
  }

  /** Types into the KERNAL keyboard buffer ($0277, count at $C6), 10 keys at a time. */
  private async type(text: string): Promise<unknown> {
    const session = this.session();
    if (!text) throw new Error('Nothing to type.');
    await this.gate(`type "${text.length > 40 ? `${text.slice(0, 40)}…` : text}" on the C64`);
    const petscii = [...text].map((c) => (c === '\n' ? 13 : c.toUpperCase().charCodeAt(0) & 0x7f));
    for (let i = 0; i < petscii.length; i += 10) {
      const chunk = petscii.slice(i, i + 10);
      // Wait for the KERNAL to empty the buffer (only while the program runs).
      for (let w = 0; w < 40; w++) {
        const r = (await session.customRequest('readMemory', { memoryReference: '0xc6', count: 1 })) as {
          data?: string;
        };
        if ((Buffer.from(r.data ?? '', 'base64')[0] ?? 0) === 0) break;
        await new Promise((res) => setTimeout(res, 50));
      }
      await session.customRequest('writeMemory', {
        memoryReference: '0x0277',
        data: Buffer.from(chunk).toString('base64'),
      });
      await session.customRequest('writeMemory', {
        memoryReference: '0xc6',
        data: Buffer.from([chunk.length]).toString('base64'),
      });
    }
    return {
      typed: petscii.length,
      note: 'Typed into the KERNAL keyboard buffer: programs that read keys with GETIN/CHRIN see them; programs that scan the keyboard matrix themselves do not.',
    };
  }

  /** PNG (base64) of the screen as it looks now, plus the text on it. Works while running. */
  private async screenshot(full: boolean): Promise<unknown> {
    const session = this.session();
    const frame = (await session.customRequest('rasterkick/screen')) as AnyScreen;
    const vic = (await session.customRequest('rasterkick/vic')) as { vic: { mode: string }; text: string[] };
    return {
      png: framePng(frame, 1, full).toString('base64'),
      running: frame.running,
      mode: vic.vic.mode,
      screenText: vic.text,
    };
  }

  private async vicState(): Promise<unknown> {
    const session = this.session();
    return session.customRequest('rasterkick/vic');
  }

  private async breakpoint(p: Record<string, unknown>): Promise<unknown> {
    if (typeof p.rasterLine === 'number') {
      const line = p.rasterLine;
      const name = `raster $${line.toString(16)}`;
      const existing = vscode.debug.breakpoints.filter(
        (b): b is vscode.FunctionBreakpoint =>
          b instanceof vscode.FunctionBreakpoint && b.functionName === name,
      );
      if (p.remove === true) {
        await this.gate(`remove the raster breakpoint at line ${line}`);
        vscode.debug.removeBreakpoints(existing);
        return { removed: existing.length, rasterLine: line };
      }
      await this.gate(`set a raster breakpoint at line ${line} ($${line.toString(16)})`);
      vscode.debug.removeBreakpoints(existing);
      vscode.debug.addBreakpoints([
        new vscode.FunctionBreakpoint(name, true, (p.condition as string) || undefined),
      ]);
      return {
        set: name,
        note: 'Shown in the Breakpoints view. Stops at the first instruction on that raster line, every frame.',
      };
    }
    let uri: vscode.Uri | undefined;
    let line: number | undefined;
    if (typeof p.label === 'string' && p.label) {
      const symbols =
        (await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
          'vscode.executeWorkspaceSymbolProvider',
          p.label,
        )) ?? [];
      const hit = symbols.find((s) => s.name === p.label);
      if (!hit) throw new Error(`No label "${p.label}" in the workspace.`);
      uri = hit.location.uri;
      line = hit.location.range.start.line + 1;
    } else if (typeof p.file === 'string' && typeof p.line === 'number') {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
      uri = vscode.Uri.file(isAbsolute(p.file) ? p.file : resolve(root, p.file));
      line = p.line;
    } else {
      throw new Error('Pass a label, or file and line.');
    }
    const where = `${vscode.workspace.asRelativePath(uri)}:${line}`;
    const existing = vscode.debug.breakpoints.filter(
      (b): b is vscode.SourceBreakpoint =>
        b instanceof vscode.SourceBreakpoint &&
        b.location.uri.fsPath === uri.fsPath &&
        b.location.range.start.line === line - 1,
    );
    if (p.remove === true) {
      await this.gate(`remove the breakpoint at ${where}`);
      vscode.debug.removeBreakpoints(existing);
      return { removed: existing.length, at: where };
    }
    const condition = typeof p.condition === 'string' && p.condition ? p.condition : undefined;
    await this.gate(`set a breakpoint at ${where}${condition ? ` when ${condition}` : ''}`);
    vscode.debug.removeBreakpoints(existing);
    vscode.debug.addBreakpoints([
      new vscode.SourceBreakpoint(
        new vscode.Location(uri, new vscode.Position(line - 1, 0)),
        true,
        condition,
      ),
    ]);
    return {
      set: where,
      ...(condition ? { condition } : {}),
      note: 'Shown in the VS Code gutter. A breakpoint on a line without code moves to the next line with code.',
    };
  }

  private async step(kind: 'over' | 'into' | 'out'): Promise<unknown> {
    const session = this.session();
    this.stopped(session);
    await this.gate(`step ${kind} in the debugger`);
    const stop = this.watcher.nextStop(session, 10_000);
    await session.customRequest(kind === 'over' ? 'next' : kind === 'into' ? 'stepIn' : 'stepOut', {
      threadId: 1,
    });
    if (!(await stop))
      return { running: true, note: 'Still running after 10 s (the subroutine did not return yet).' };
    return this.state();
  }

  private async continue(waitMs: number): Promise<unknown> {
    const session = this.session();
    await this.gate('continue the program');
    const stop = this.watcher.nextStop(session, waitMs);
    await session.customRequest('continue', { threadId: 1 });
    if (!(await stop)) return { running: true, note: `No breakpoint hit within ${waitMs} ms.` };
    return this.state();
  }

  private async pause(): Promise<unknown> {
    const session = this.session();
    if (this.watcher.state(session).stopped) return this.state();
    const stop = this.watcher.nextStop(session, 5_000);
    await session.customRequest('pause', { threadId: 1 });
    await stop;
    return this.state();
  }

  private async start(file: string | undefined, stopOnEntry: boolean): Promise<unknown> {
    await this.gate('build the project and start debugging in VICE');
    const root = vscode.workspace.workspaceFolders?.[0];
    const main = file
      ? isAbsolute(file)
        ? file
        : resolve(root?.uri.fsPath ?? process.cwd(), file)
      : undefined;
    const started = new Promise<vscode.DebugSession>((ok) => {
      const sub = vscode.debug.onDidStartDebugSession((s) => {
        if (s.type === DEBUG_TYPE) {
          sub.dispose();
          ok(s);
        }
      });
    });
    const ok = await vscode.debug.startDebugging(root, {
      type: DEBUG_TYPE,
      request: 'launch',
      name: 'Debug in VICE (agent)',
      ...(main ? { main } : {}),
      stopOnEntry,
    });
    if (!ok) throw new Error('Debugging did not start (did the build fail? see rk_diagnostics).');
    const session = await started;
    if (stopOnEntry && !this.watcher.state(session).stopped) await this.watcher.nextStop(session, 20_000);
    return this.state(session);
  }
}
