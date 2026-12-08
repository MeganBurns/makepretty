import { format, minify } from '@makepretty/core';
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.js';

describe('examples', () => {
  it('has 3–5 examples with unique ids', () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(3);
    expect(EXAMPLES.length).toBeLessThanOrEqual(5);
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
  });

  it.each(EXAMPLES.map((e) => [e.id, e.text]))('%s formats safely and stably', (_, text) => {
    const once = format(text);
    expect(once.formatted).toBe(true);
    expect(format(once.text).text).toBe(once.text);
    expect(minify(text).formatted).toBe(true);
  });

  it('the first-load example is messy (Format changes it)', () => {
    const first = EXAMPLES[0]!.text;
    expect(format(first).text).not.toBe(first);
  });
});
