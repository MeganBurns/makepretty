// The copy-as-HTML palette must match what the editor shows in the light theme: every `.cm-tok-*`
// rule in styles.css, with its var(--…) colours resolved from the light :root block.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractThemeBlock, extractVars } from '../test-support/theme-css.js';
import { LIGHT_PALETTE } from './palette.js';

const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const light = extractVars(extractThemeBlock(css, 'light'), {});

/** `.cm-tok-x { a: b; c: var(--y); }` → { 'cm-tok-x': 'a:b;c:#hex' }, as inline-style text. */
function tokenRules(): Record<string, string> {
  const rules: Record<string, string> = {};
  for (const m of css.matchAll(/^\.(cm-tok-[\w-]+)\s*\{([^}]*)\}/gm)) {
    const declarations = m[2]!
      .split(';')
      .map((d) => d.trim())
      .filter((d) => d !== '' && !d.startsWith('text-decoration-skip-ink'))
      .map((d) => {
        const [prop, ...rest] = d.split(':');
        const value = rest
          .join(':')
          .trim()
          .replace(/var\(--([\w-]+)\)/g, (_, name: string) => {
            const hex = light[name];
            if (!hex) throw new Error(`--${name} is not defined in the light theme`);
            return hex;
          });
        return `${prop!.trim()}:${value}`;
      });
    rules[m[1]!] = declarations.join(';');
  }
  return rules;
}

describe('LIGHT_PALETTE', () => {
  const rules = tokenRules();

  it('has exactly the token classes styles.css styles', () => {
    expect(Object.keys(LIGHT_PALETTE.tokens).sort()).toEqual(Object.keys(rules).sort());
  });

  it.each(Object.entries(LIGHT_PALETTE.tokens))('%s matches styles.css', (name, style) => {
    expect(style).toBe(rules[name]);
  });

  it('uses the light background, foreground and the system monospace stack', () => {
    expect(LIGHT_PALETTE.block).toContain(`background:${light['bg']}`);
    expect(LIGHT_PALETTE.block).toContain(`color:${light['fg']}`);
    expect(LIGHT_PALETTE.block).toContain(
      'font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    );
  });

  it('contains only fixed, inert values (no url(), expression(), quotes or markup)', () => {
    for (const style of [LIGHT_PALETTE.block, ...Object.values(LIGHT_PALETTE.tokens)]) {
      expect(style).toMatch(/^[a-z0-9:;#, -]+$/i);
    }
  });
});
