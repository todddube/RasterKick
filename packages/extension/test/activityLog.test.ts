import { describe, expect, it } from 'vitest';
import { ActivityLog, formatClock } from '../src/views/activityLog';

describe('ActivityLog', () => {
  it('lists newest first, defaults to ok, and notifies listeners', () => {
    const log = new ActivityLog();
    let changes = 0;
    log.onDidChange(() => changes++);
    log.add({ kind: 'build', text: 'one' });
    log.add({ kind: 'build', text: 'two', ok: false });
    expect(log.list().map((e) => e.text)).toEqual(['two', 'one']);
    expect(log.list().map((e) => e.ok)).toEqual([false, true]);
    expect(changes).toBe(2);
  });

  it('caps its size by dropping the oldest', () => {
    const log = new ActivityLog(3);
    for (const t of ['a', 'b', 'c', 'd']) log.add({ kind: 'info', text: t });
    expect(log.list().map((e) => e.text)).toEqual(['d', 'c', 'b']);
  });

  it('clears and stops notifying disposed listeners', () => {
    const log = new ActivityLog();
    let n = 0;
    const sub = log.onDidChange(() => n++);
    log.add({ kind: 'info', text: 'x' });
    sub.dispose();
    log.clear();
    expect(log.list()).toEqual([]);
    expect(n).toBe(1);
  });

  it('formats the clock as HH:MM:SS', () => {
    expect(formatClock(new Date(2026, 11, 19, 7, 5, 9))).toBe('07:05:09');
  });
});
