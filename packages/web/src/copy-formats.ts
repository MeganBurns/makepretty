// Pure builders for the copy formats (CLAUDE.md §6 "Places text is output"). No DOM: the HTML is a
// string built only from core's escapeHtml() and the fixed palette table, so it is unit-testable in
// Node and never goes through an HTML sink in this page. Text is copied exactly as written: these
// functions only wrap it, they never change it.
import { escapeHtml, tokenize } from '@makepretty/core';
import { classNameForToken, computeCommandPositions } from './editor/highlight.js';
import { LIGHT_PALETTE, type Palette } from './editor/palette.js';

/** Length of the longest run of consecutive backticks in `text` (0 when there are none). */
export function longestBacktickRun(text: string): number {
  let longest = 0;
  let run = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0x60) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  return longest;
}

/**
 * A fenced Markdown code block tagged `spl`. SPL uses backticks (macros, ```inline comments```),
 * so the fence is one backtick longer than the longest run inside the query, and never shorter
 * than the usual three: no line of the query can close the block early.
 */
export function toMarkdown(text: string): string {
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(text) + 1));
  const body = text.endsWith('\n') ? text : `${text}\n`;
  return `${fence}spl\n${body}${fence}\n`;
}

/**
 * Coloured HTML: one <pre> with an inline-styled <span> per highlighted token, coloured exactly as
 * the editor colours it (same tokenizer, same classifier). Every style value comes from `palette`;
 * the query only ever appears as escaped text content, never in an attribute.
 *
 * HTML parsers drop one newline straight after `<pre>`. Doubling it isn't enough: Chromium
 * re-serializes clipboard HTML, which drops the extra one again. So a leading newline goes inside a
 * bare `<span>`, where no parser drops it and re-serializing keeps it.
 *
 * Known limit: U+0000 can't be carried by HTML at all (parsers drop it); the text/plain copy that
 * goes on the clipboard alongside this is exact.
 */
export function toHtml(text: string, palette: Palette = LIGHT_PALETTE): string {
  const tokens = tokenize(text);
  const positions = computeCommandPositions(tokens);
  let out = `<pre style="${palette.block}">`;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const escaped = escapeHtml(token.value);
    const style = classNameForToken(token, { isCommandPosition: positions[i]! })
      .split(' ')
      .map((name) => palette.tokens[name])
      .filter((s): s is string => s !== undefined)
      .join(';');
    if (style) out += `<span style="${style}">${escaped}</span>`;
    else if (i === 0 && token.value.startsWith('\n')) out += `<span>${escaped}</span>`;
    else out += escaped;
  }
  return `${out}</pre>`;
}
