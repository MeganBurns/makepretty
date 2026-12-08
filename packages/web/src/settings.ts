// User settings: the formatter options, validated on every load (CLAUDE.md §6: local storage is
// untrusted input). Only settings are ever stored; query text never is (no autosave, no history).
import { DEFAULT_FORMAT_OPTIONS, normalizeOptions, type FormatOptions } from '@makepretty/core';

export type Settings = Readonly<FormatOptions>;

export const SETTINGS_KEY = 'makepretty:settings';
const SETTINGS_VERSION = 1;

/** The subset of the Storage API we use, so tests can pass a fake. */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function defaultSettings(): Settings {
  return Object.freeze(normalizeOptions(undefined));
}

/**
 * Turns whatever is in storage into valid settings. Never throws. Anything that isn't a plain
 * object with the right version gives the defaults; each known key is then checked on its own
 * (core's normalizeOptions reads own keys only). The result is a fresh literal, never the parsed
 * object, so keys like `__proto__` or `constructor` can't reach it.
 */
export function parseSettings(raw: string | null): Settings {
  if (typeof raw !== 'string' || raw === '') return defaultSettings();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaultSettings();
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return defaultSettings();
  }
  if (!Object.hasOwn(parsed, 'v') || (parsed as { v: unknown }).v !== SETTINGS_VERSION) {
    return defaultSettings();
  }
  return Object.freeze(normalizeOptions(parsed));
}

const OPTION_KEYS = Object.keys(DEFAULT_FORMAT_OPTIONS) as (keyof FormatOptions)[];

/**
 * The valid options in untrusted input (a share link's `o`), as a fresh partial object. Uses the
 * same checks as settings (core's normalizeOptions, own keys only), but strictly: a key is kept only
 * when its value is already valid exactly as given, so an out-of-range width is dropped rather than
 * clamped. Unknown keys, `__proto__` and `constructor` never get through. Never throws.
 */
export function pickOptions(input: unknown): Partial<Settings> {
  const picked: Partial<Record<keyof FormatOptions, unknown>> = {};
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return {};
  for (const key of OPTION_KEYS) {
    if (!Object.hasOwn(input, key)) continue;
    const value: unknown = (input as Record<string, unknown>)[key];
    if (normalizeOptions({ [key]: value })[key] === value) picked[key] = value;
  }
  return picked as Partial<Settings>;
}

export function serializeSettings(settings: Settings): string {
  const s = normalizeOptions(settings);
  return JSON.stringify({
    v: SETTINGS_VERSION,
    indent: s.indent,
    pipePosition: s.pipePosition,
    keywordCase: s.keywordCase,
    breakLongLists: s.breakLongLists,
    printWidth: s.printWidth,
  });
}

/**
 * Returns local storage, or null when the browser refuses it (privacy modes and sandboxed frames
 * can throw on the `localStorage` getter itself).
 */
export function browserStorage(): SettingsStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSettings(storage: SettingsStorage | null): Settings {
  if (!storage) return defaultSettings();
  try {
    return parseSettings(storage.getItem(SETTINGS_KEY));
  } catch {
    return defaultSettings();
  }
}

/** Returns false when the write failed (storage full or unavailable); settings still apply. */
export function saveSettings(storage: SettingsStorage | null, settings: Settings): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SETTINGS_KEY, serializeSettings(settings));
    return true;
  } catch {
    return false;
  }
}
