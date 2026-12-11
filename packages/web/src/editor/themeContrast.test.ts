// CLAUDE.md §10/§7: WCAG AA contrast (4.5:1) for every token colour, in every theme. Rather than
// a one-off manual check, this reads the real styles.css and computes it — a colour change that
// breaks contrast fails this test instead of only being caught by eye.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractThemeBlock, extractVars } from '../test-support/theme-css.js';

const cssPath = fileURLToPath(new URL('../styles.css', import.meta.url));
const css = readFileSync(cssPath, 'utf8');

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const [lighter, darker] = lumA > lumB ? [lumA, lumB] : [lumB, lumA];
  return (lighter + 0.05) / (darker + 0.05);
}

const TOKEN_VARS = [
  'tok-command-generating',
  'tok-command-streaming',
  'tok-command-transforming',
  'tok-command-orchestrating',
  'tok-command-dataset',
  'tok-command-unknown',
  'tok-string',
  'tok-field',
  'tok-macro',
  'tok-comment',
  'tok-placeholder',
  'tok-time',
  'tok-operator',
  'tok-boolean',
  'tok-keyword',
  'tok-number',
  'tok-word',
  'tok-unknown',
  'tok-pipe',
  'tok-punct',
];

const light = extractVars(extractThemeBlock(css, 'light'), {});
const dark = extractVars(extractThemeBlock(css, 'light'), {}, 'dark');
const highContrast = extractVars(extractThemeBlock(css, 'high-contrast'), light);
const colourblind = extractVars(extractThemeBlock(css, 'colourblind'), light);

describe('theme token colours meet WCAG AA (4.5:1) against their own background', () => {
  it('reads different colours for light and dark', () => {
    expect(light['bg']).toBe('#ffffff');
    expect(dark['bg']).toBe('#141519');
  });

  it('found all four theme blocks with a --bg and every --tok-* variable', () => {
    for (const theme of [light, dark, highContrast, colourblind]) {
      expect(theme['bg']).toMatch(/^#[0-9a-fA-F]{6}$/);
      for (const name of TOKEN_VARS) {
        expect(theme[name], `missing --${name}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it.each([
    ['light', light],
    ['dark', dark],
    ['high-contrast', highContrast],
    ['colourblind', colourblind],
  ] as const)('%s theme', (_themeName, theme) => {
    const bg = theme['bg']!;
    for (const name of TOKEN_VARS) {
      const ratio = contrastRatio(theme[name]!, bg);
      expect(
        ratio,
        `--${name} (${theme[name]}) vs --bg (${bg}) = ${ratio.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
