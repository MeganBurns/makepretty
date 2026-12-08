// Keeps the cursor on the same token after Format or Minify. Both only change whitespace (and,
// with keywordCase, the case of a keyword), so the n-th non-whitespace token of the old text is the
// n-th of the new one (the verify() guarantee, docs/adr/0010-formatter-safety.md).
import { tokenize, type Token } from '@makepretty/core';

function significant(text: string): Token[] {
  return tokenize(text).filter((t) => t.type !== 'WHITESPACE' && t.type !== 'NEWLINE');
}

/** Maps `offset` in `oldText` to the matching position in `newText`; always in [0, newText.length]. */
export function mapOffset(oldText: string, newText: string, offset: number): number {
  const clamp = (n: number): number => Math.max(0, Math.min(newText.length, n));
  if (offset <= 0) return 0;
  if (offset >= oldText.length) return newText.length;
  const before = significant(oldText);
  const after = significant(newText);
  if (before.length !== after.length) return clamp(offset);

  for (let i = 0; i < before.length; i++) {
    const t = before[i]!;
    const n = after[i]!;
    if (offset < t.start) return n.start; // in whitespace: start of the next token
    if (offset <= t.end) return clamp(n.start + Math.min(offset - t.start, n.end - n.start));
  }
  return newText.length; // trailing whitespace
}
