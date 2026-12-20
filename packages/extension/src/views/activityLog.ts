/** What the Activity view lists: newest first, capped. No `vscode` import so it is unit-testable. */
export interface ActivityEntry {
  readonly id: number;
  readonly time: Date;
  readonly kind: 'build' | 'run' | 'debug' | 'agent' | 'info';
  readonly ok: boolean;
  readonly text: string;
  readonly detail?: string;
  /** What clicking the row does. */
  readonly command?: string;
  readonly args?: readonly unknown[];
}

export type NewActivity = Omit<ActivityEntry, 'id' | 'time' | 'ok'> & { ok?: boolean };

export class ActivityLog {
  private entries: ActivityEntry[] = [];
  private nextId = 1;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly max = 40) {}

  add(entry: NewActivity, now = new Date()): void {
    this.entries.unshift({ ok: true, ...entry, id: this.nextId++, time: now });
    if (this.entries.length > this.max) this.entries.length = this.max;
    this.emit();
  }

  /** Newest first. */
  list(): readonly ActivityEntry[] {
    return this.entries;
  }

  clear(): void {
    this.entries = [];
    this.emit();
  }

  onDidChange(listener: () => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}

export function formatClock(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
