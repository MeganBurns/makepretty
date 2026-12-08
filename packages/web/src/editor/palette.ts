// The fixed theme table for "Copy as HTML" (CLAUDE.md §6): inline styles, because Outlook and
// other mail clients strip classes. Always the light theme: pasted code usually lands on a white
// page. Values here are constants, never derived from the query. palette.test.ts checks every
// entry against the `.cm-tok-*` rules and light-theme variables in styles.css, so this can't drift
// from what the editor shows.

export interface Palette {
  /** Inline style for the wrapping <pre>. */
  readonly block: string;
  /** Inline style per highlight class (from editor/highlight.ts classNameForToken). */
  readonly tokens: Readonly<Record<string, string>>;
}

export const LIGHT_PALETTE: Palette = Object.freeze({
  block:
    'margin:0;padding:8px;background:#ffffff;color:#1d1d1f;' +
    'font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;white-space:pre',
  tokens: Object.freeze({
    'cm-tok-command-generating': 'color:#0a7227;font-weight:600',
    'cm-tok-command-streaming': 'color:#0b5cad;font-weight:600',
    'cm-tok-command-transforming': 'color:#7a3b9e;font-weight:600',
    'cm-tok-command-orchestrating': 'color:#0e7490;font-weight:600',
    'cm-tok-command-dataset': 'color:#8a4b08;font-weight:600',
    'cm-tok-command-unknown': 'color:#1d1d1f;font-weight:600',
    'cm-tok-command-deprecated': 'text-decoration:underline wavy #b3261e',
    'cm-tok-pipe': 'color:#0b5cad;font-weight:600',
    'cm-tok-punct': 'color:#555b63',
    'cm-tok-string': 'color:#8a4b08',
    'cm-tok-field': 'color:#a3195b',
    'cm-tok-macro': 'color:#a3267a',
    'cm-tok-comment': 'color:#5a6168;font-style:italic',
    'cm-tok-placeholder': 'color:#0b6e62;font-weight:600',
    'cm-tok-time': 'color:#4338ca',
    'cm-tok-operator': 'color:#44494f',
    'cm-tok-boolean': 'color:#b3261e;font-weight:600',
    'cm-tok-keyword': 'color:#1d4ed8',
    'cm-tok-number': 'color:#0a6e4e',
    'cm-tok-word': 'color:#1d1d1f',
    'cm-tok-unknown': 'color:#555b63;text-decoration:underline dotted',
  }),
});
