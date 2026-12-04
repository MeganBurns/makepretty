// CLAUDE.md §10/§7: WCAG AA contrast (4.5:1) for every token colour, in every theme. Rather than
// a one-off manual check, this reads the real styles.css and computes it — a colour change that
// breaks contrast fails this test instead of only being caught by eye.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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

/** Extracts the `{ ... }` block (braces balanced) that starts right after `/* THEME: name * /`. */
function extractThemeBlock(name: string): string {
  // Prefix match, not the full comment: the colourblind block's marker comment runs onto a
  // second line with an explanation before its closing `*/`.
  const marker = `/* THEME: ${name}`;
  const markerIndex = css.indexOf(marker);
  if (markerIndex === -1) throw new Error(`no "${marker}" marker found in styles.css`);
  const braceStart = css.indexOf('{', markerIndex);
  let depth = 0;
  let i = braceStart;
  for (; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return css.slice(braceStart, i + 1);
}

/** Pulls `--name: #rrggbb;` custom-property declarations out of a block. Falls back to `fallback`
 * for variables not redeclared in that theme's block (e.g. dark reuses light's hidden-char vars
 * only where it does redeclare them; themes that don't touch a variable inherit :root's value). */
function extractVars(block: string, fallback: Record<string, string>): Record<string, string> {
  const vars: Record<string, string> = { ...fallback };
  const re = /--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g;
  for (const match of block.matchAll(re)) {
    vars[match[1]!] = match[2]!;
  }
  return vars;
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

const light = extractVars(extractThemeBlock('light'), {});
const dark = extractVars(extractThemeBlock('dark'), light);
const highContrast = extractVars(extractThemeBlock('high-contrast'), light);
const colourblind = extractVars(extractThemeBlock('colourblind'), light);

describe('theme token colours meet WCAG AA (4.5:1) against their own background', () => {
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
