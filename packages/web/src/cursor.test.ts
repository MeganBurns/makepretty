import { format, minify } from '@makepretty/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { mapOffset } from './cursor.js';

const runs = Number(process.env.FUZZ_RUNS ?? 100);

describe('mapOffset', () => {
  const before = 'index=a   |stats count by host|sort - count';
  const after = format(before).text;

  it('keeps the cursor inside the same token at the same offset', () => {
    const at = before.indexOf('host') + 2;
    const mapped = mapOffset(before, after, at);
    expect(after.slice(mapped - 2, mapped + 2)).toBe('host');
  });

  it('moves a cursor in whitespace to the start of the next token', () => {
    const at = before.indexOf('|') - 1;
    expect(after.slice(mapOffset(before, after, at), mapOffset(before, after, at) + 1)).toBe('|');
  });

  it('maps the ends and an empty document', () => {
    expect(mapOffset(before, after, 0)).toBe(0);
    expect(mapOffset(before, after, before.length)).toBe(after.length);
    expect(mapOffset('', '', 0)).toBe(0);
    expect(mapOffset('a ', 'a', 1)).toBe(1);
  });

  it('falls back to a clamped offset if the token sequences differ', () => {
    expect(mapOffset('a b c', 'a', 3)).toBe(1);
  });

  it('always lands within the new text', () => {
    fc.assert(
      fc.property(fc.string(), fc.nat(), (text, n) => {
        for (const out of [format(text).text, minify(text).text]) {
          const mapped = mapOffset(text, out, text.length ? n % (text.length + 1) : 0);
          expect(mapped).toBeGreaterThanOrEqual(0);
          expect(mapped).toBeLessThanOrEqual(out.length);
        }
      }),
      { numRuns: runs },
    );
  });
});
