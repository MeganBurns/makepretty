// public/assets/theme-init.js runs before the bundle, so it can't import settings.ts. This checks the
// two always agree on which theme is saved.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { parseSettings, serializeSettings, defaultSettings, SETTINGS_KEY } from './settings.js';

const script = readFileSync(
  fileURLToPath(new URL('../public/assets/theme-init.js', import.meta.url)),
  'utf8',
);

/** The theme the script applies: what it sets data-theme to, or 'system' if nothing. */
function applied(getItem: (key: string) => string | null): string {
  const dataset: { theme?: string } = {};
  runInNewContext(script, {
    document: { documentElement: { dataset } },
    localStorage: { getItem },
  });
  return dataset.theme ?? 'system';
}

describe('theme-init.js', () => {
  it.each([
    ...(['system', 'light', 'dark'] as const).map((theme) =>
      serializeSettings({ ...defaultSettings(), theme }),
    ),
    null,
    '',
    'null',
    '{"theme":',
    '[]',
    '"dark"',
    '{"theme":"dark"}',
    '{"v":2,"theme":"dark"}',
    '{"v":"1","theme":"dark"}',
    '{"v":1,"theme":"neon"}',
    '{"v":1,"theme":["dark"]}',
    '{"v":1,"__proto__":{"theme":"dark"}}',
    '{"v":1,"indent":2}',
  ])('agrees with parseSettings on %j', (raw) => {
    expect(applied((key) => (key === SETTINGS_KEY ? raw : null))).toBe(parseSettings(raw).theme);
  });

  it('applies saved themes', () => {
    expect(applied(() => '{"v":1,"theme":"dark"}')).toBe('dark');
    expect(applied(() => '{"v":1,"theme":"light"}')).toBe('light');
  });

  it('survives blocked storage', () => {
    expect(
      applied(() => {
        throw new Error('SecurityError');
      }),
    ).toBe('system');
  });
});
