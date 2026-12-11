// Test-only helpers for reading theme values out of styles.css (shared by themeContrast.test.ts and
// palette.test.ts). Pure string functions: the tests read the file. Never imported by shipped code.

/** Extracts the `{ ... }` block (braces balanced) that starts right after `/* THEME: name * /`. */
export function extractThemeBlock(css: string, name: string): string {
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

/** Pulls `--name: #rrggbb;` and `--name: light-dark(#rrggbb, #rrggbb);` (taking the `scheme` side)
 * out of a block. Variables the block doesn't declare come from `fallback`, as they would inherit
 * :root's value in the browser. */
export function extractVars(
  block: string,
  fallback: Record<string, string>,
  scheme: 'light' | 'dark' = 'light',
): Record<string, string> {
  const vars: Record<string, string> = { ...fallback };
  const re =
    /--([\w-]+):\s*(?:(#[0-9a-fA-F]{6})|light-dark\((#[0-9a-fA-F]{6}), (#[0-9a-fA-F]{6})\));/g;
  for (const match of block.matchAll(re)) {
    vars[match[1]!] = (match[2] ?? (scheme === 'dark' ? match[4] : match[3]))!;
  }
  return vars;
}
