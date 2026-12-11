import { DEFAULT_FORMAT_OPTIONS } from '@makepretty/core';
import { describe, expect, it } from 'vitest';
import {
  browserStorage,
  defaultSettings,
  loadSettings,
  normalizeSettings,
  parseSettings,
  pickOptions,
  saveSettings,
  serializeSettings,
  SETTINGS_KEY,
  type SettingsStorage,
} from './settings.js';

const defaults = { ...DEFAULT_FORMAT_OPTIONS, theme: 'system' as const };
const stored = (o: Record<string, unknown>): string => JSON.stringify({ v: 1, ...o });

describe('parseSettings', () => {
  it.each([
    ['null', null],
    ['empty string', ''],
    ['invalid JSON', '{"indent":'],
    ['an array', '[2,4]'],
    ['a number', '42'],
    ['a string', '"indent"'],
    ['JSON null', 'null'],
    ['no version', '{"indent":2}'],
    ['a wrong version', '{"v":2,"indent":2}'],
    ['a string version', '{"v":"1","indent":2}'],
  ])('falls back to defaults for %s', (_, raw) => {
    expect(parseSettings(raw)).toEqual(defaults);
  });

  it('round-trips valid settings', () => {
    const s = {
      indent: 'tab',
      pipePosition: 'lineEnd',
      keywordCase: 'upper',
      breakLongLists: false,
      printWidth: 60,
      theme: 'dark',
    } as const;
    expect(parseSettings(serializeSettings(s))).toEqual(s);
  });

  it('checks each key on its own and drops unknown keys', () => {
    const s = parseSettings(
      stored({
        indent: 3,
        pipePosition: 'middle',
        keywordCase: 'UPPER',
        breakLongLists: 'yes',
        printWidth: 50,
        theme: '#ff0000',
        extra: { a: 1 },
      }),
    );
    expect(s).toEqual({ ...defaults, printWidth: 50 });
    expect(Object.keys(s).sort()).toEqual(Object.keys(defaults).sort());
  });

  it.each([
    ['a string', '80', defaults.printWidth],
    ['null', null, defaults.printWidth],
    ['too small', 5, 20],
    ['too large', 1e9, 1000],
    ['fractional', 72.9, 72],
    ['negative', -100, 20],
  ])('handles a printWidth that is %s', (_, printWidth, expected) => {
    expect(parseSettings(stored({ printWidth })).printWidth).toBe(expected);
  });

  it('ignores Infinity (1e999) and NaN (which JSON turns into null)', () => {
    expect(parseSettings('{"v":1,"printWidth":1e999}').printWidth).toBe(defaults.printWidth);
    expect(parseSettings(stored({ printWidth: NaN })).printWidth).toBe(defaults.printWidth);
  });

  it('ignores __proto__ and constructor payloads and pollutes nothing', () => {
    const payloads = [
      '{"v":1,"__proto__":{"indent":2,"polluted":true}}',
      '{"v":1,"constructor":{"prototype":{"polluted":true}},"indent":"tab"}',
      '{"__proto__":{"v":1,"indent":2}}',
    ];
    const results = payloads.map(parseSettings);
    expect(results[0]).toEqual(defaults);
    expect(results[1]).toEqual({ ...defaults, indent: 'tab' });
    expect(results[2]).toEqual(defaults);
    for (const r of results) {
      expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
      expect(Object.hasOwn(r, '__proto__')).toBe(false);
      expect(Object.hasOwn(r, 'constructor')).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).indent).toBeUndefined();
  });

  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    ['system', 'system'],
    ['DARK', 'system'],
    ['"><script>', 'system'],
    [['dark'], 'system'],
    [1, 'system'],
    [null, 'system'],
  ])('reads theme %j as %s', (theme, expected) => {
    expect(parseSettings(stored({ theme })).theme).toBe(expected);
  });

  it('reads settings saved before themes existed', () => {
    expect(parseSettings(stored({ indent: 2 }))).toEqual({ ...defaults, indent: 2 });
  });

  it('ignores an inherited theme', () => {
    expect(normalizeSettings(Object.create({ theme: 'dark' })).theme).toBe('system');
  });

  it('returns frozen objects', () => {
    expect(Object.isFrozen(parseSettings(stored({ indent: 2 })))).toBe(true);
    expect(Object.isFrozen(defaultSettings())).toBe(true);
  });
});

describe('loadSettings / saveSettings', () => {
  const memory = (): SettingsStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
    };
  };
  const throwing: SettingsStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };

  it('saves only the known settings under one key and loads them back', () => {
    const storage = memory();
    const s = { ...defaults, indent: 2 as const };
    expect(saveSettings(storage, s)).toBe(true);
    expect([...storage.data.keys()]).toEqual([SETTINGS_KEY]);
    expect(JSON.parse(storage.data.get(SETTINGS_KEY)!)).toEqual({ v: 1, ...s });
    expect(loadSettings(storage)).toEqual(s);
  });

  it('serializes only known keys even when handed extra ones', () => {
    const sneaky = { ...defaults, text: 'index=secret' } as unknown as typeof defaults;
    expect(serializeSettings(sneaky)).not.toContain('secret');
  });

  it('uses defaults and reports failure when storage throws or is missing', () => {
    expect(loadSettings(throwing)).toEqual(defaults);
    expect(saveSettings(throwing, defaults)).toBe(false);
    expect(loadSettings(null)).toEqual(defaults);
    expect(saveSettings(null, defaults)).toBe(false);
  });

  it('uses defaults for tampered stored values', () => {
    const storage = memory();
    storage.data.set(SETTINGS_KEY, '<script>alert(1)</script>');
    expect(loadSettings(storage)).toEqual(defaults);
  });

  it('browserStorage returns null when the localStorage getter throws', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(browserStorage()).toBeNull();
    } finally {
      if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});

describe('pickOptions', () => {
  it('keeps exactly the valid known keys, as a fresh plain object', () => {
    const input = JSON.parse(
      '{"__proto__":{"indent":"tab"},"constructor":{"prototype":{"x":1}},"indent":"tab","printWidth":80,"keywordCase":"upper","pipePosition":"middle","breakLongLists":false,"extra":true}',
    ) as unknown;
    const picked = pickOptions(input);
    expect(picked).toEqual({
      indent: 'tab',
      printWidth: 80,
      keywordCase: 'upper',
      breakLongLists: false,
    });
    expect(Object.getPrototypeOf(picked)).toBe(Object.prototype);
    expect(picked).not.toBe(input);
  });

  it('drops values that settings would only clamp or replace', () => {
    expect(pickOptions({ printWidth: 5 })).toEqual({});
    expect(pickOptions({ printWidth: 80.5 })).toEqual({});
    expect(pickOptions({ printWidth: Number.NaN })).toEqual({});
    expect(pickOptions({ printWidth: '80' })).toEqual({});
    expect(pickOptions({ indent: 3 })).toEqual({});
    expect(pickOptions({ breakLongLists: 1 })).toEqual({});
  });

  it('returns {} for anything that is not a plain object', () => {
    for (const input of [null, undefined, 1, 'indent', [2], true])
      expect(pickOptions(input)).toEqual({});
  });

  it('never picks the theme, so it cannot travel in a share link', () => {
    expect(pickOptions({ ...defaults, theme: 'dark' })).toEqual({ ...DEFAULT_FORMAT_OPTIONS });
  });

  it('reads own properties only', () => {
    expect(pickOptions(Object.create({ indent: 2 }))).toEqual({});
  });
});
