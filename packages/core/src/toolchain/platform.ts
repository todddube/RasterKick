/**
 * Per-OS values. Settings sync between machines (the owner's settings.json holds both
 * macOS and Windows paths), so every path setting may be a plain string or an object
 * keyed by OS. See spec/02-configuration.md "Per-OS paths".
 */

import type { OsKey } from './types';

export type { OsKey } from './types';

export type PerOs<T> = T | Partial<Record<OsKey, T>>;

export function osKey(platform: NodeJS.Platform = process.platform): OsKey {
  if (platform === 'darwin') return 'osx';
  if (platform === 'win32') return 'windows';
  return 'linux';
}

function isPerOsObject<T>(value: PerOs<T>): value is Partial<Record<OsKey, T>> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    ('osx' in value || 'windows' in value || 'linux' in value)
  );
}

/** Picks the value for `platform`; a plain value applies to every OS. Empty strings count as unset. */
export function resolvePerOs<T>(
  value: PerOs<T> | undefined,
  platform: NodeJS.Platform = process.platform,
): T | undefined {
  if (value === undefined || value === null) return undefined;
  const picked = isPerOsObject(value) ? value[osKey(platform)] : (value as T);
  if (typeof picked === 'string' && picked.trim() === '') return undefined;
  return picked;
}

/** Guesses which OS a path was written for, used when importing settings synced from another machine. */
export function pathStyle(path: string): OsKey | undefined {
  if (/^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')) return 'windows';
  if (path.startsWith('/Applications/') || path.startsWith('/Users/') || path.includes('.app/')) return 'osx';
  if (path.startsWith('/')) return undefined; // could be macOS or Linux
  return undefined;
}

/**
 * Sets (or clears, with an empty value) one OS slot of a per-OS setting and returns the value to
 * store. A plain string that looks like another OS's path is kept in that OS's slot; the result
 * collapses back to a plain string when only `here` is set, and to undefined when nothing is.
 */
export function setPerOs(
  current: PerOs<string> | undefined,
  os: OsKey,
  value: string,
  here: OsKey = osKey(),
): PerOs<string> | undefined {
  const slots: Partial<Record<OsKey, string>> = {};
  if (current && typeof current === 'object') Object.assign(slots, current);
  else if (typeof current === 'string' && current.trim() !== '') slots[pathStyle(current) ?? here] = current;
  const v = value.trim();
  if (v) slots[os] = v;
  else delete slots[os];
  const keys = (Object.keys(slots) as OsKey[]).filter((k) => slots[k]);
  if (keys.length === 0) return undefined;
  if (keys.length === 1 && keys[0] === here) return slots[here];
  return slots;
}
