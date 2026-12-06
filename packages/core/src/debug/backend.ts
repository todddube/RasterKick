/**
 * What the debug adapter needs from an emulator (spec/01-architecture.md, DebugBackend).
 * Implemented by ViceSession (VICE binary monitor) and RetroDebuggerSession (WebSocket).
 */
import type { EventEmitter } from 'node:events';
import type { CheckpointSpec, MemSpace } from '../vice/protocol';
import type { DisplayFrame, Registers, StopInfo } from '../vice/session';

export interface BackendCapabilities {
  /** Breakpoint conditions (VICE monitor expressions). */
  readonly conditions: boolean;
  /** 'native': setRasterBreakpoint; 'checkpoint': a full-range checkpoint with `RL == N`. */
  readonly rasterBreakpoints: 'native' | 'checkpoint';
  /** Which registers can be changed. */
  readonly registerWrite: 'all' | 'pc';
}

/** A screen grab as a PNG (RetroDebugger renders it itself). */
export interface PngFrame {
  readonly png: Buffer;
  readonly width: number;
  readonly height: number;
}

export interface BackendEvents {
  stopped: [StopInfo];
  resumed: [number];
  closed: [];
}

export interface DebugBackend extends EventEmitter<BackendEvents> {
  readonly kind: 'vice' | 'retrodebugger';
  readonly capabilities: BackendCapabilities;
  readonly isRunning: boolean;

  setCheckpoint(cp: CheckpointSpec, condition?: string): Promise<{ readonly id: number }>;
  deleteCheckpoint(id: number): Promise<void>;
  toggleCheckpoint(id: number, enabled: boolean): Promise<void>;
  /** Total CPU cycles since power-on, when the emulator counts them (RetroDebugger). */
  cycles?(): Promise<number>;
  /** Only when capabilities.rasterBreakpoints is 'native'. */
  setRasterBreakpoint?(line: number): Promise<{ readonly id: number }>;

  readRegisters(): Promise<Registers>;
  writeRegister(name: string, value: number): Promise<void>;
  /** Banks: 'cpu' (what the CPU sees, I/O included), 'ram', 'io'. */
  readMemory(address: number, length: number, bank?: string, memspace?: MemSpace): Promise<Buffer>;
  writeMemory(address: number, data: Uint8Array, bank?: string): Promise<void>;

  pause(): Promise<StopInfo>;
  resume(): Promise<void>;
  stepInstruction(): Promise<StopInfo>;
  stepOver(): Promise<StopInfo>;
  stepOut(): Promise<StopInfo>;
  waitForStop(timeoutMs?: number): Promise<StopInfo>;

  /** Loads and runs a program. */
  autostart(prg: string): Promise<void>;
  display(): Promise<DisplayFrame | PngFrame>;

  /** Disconnect, leaving the emulator running. */
  detach(): Promise<void>;
  /** Ask the emulator to quit. */
  quit(): Promise<void>;
}

export function isPngFrame(f: DisplayFrame | PngFrame): f is PngFrame {
  return 'png' in f;
}
