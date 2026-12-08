import process from 'node:process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { escapeHtml } from './escape.js';
import { anyInput } from './test-support/spl-arbitraries.js';

const FUZZ_RUNS = Number(process.env.FUZZ_RUNS) || 100;

/** Test-only inverse of escapeHtml: decodes exactly the five entities it produces. */
function unescape(html: string): string {
  return html.replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) =>
    name === 'amp' ? '&' : name === 'lt' ? '<' : name === 'gt' ? '>' : name === 'quot' ? '"' : "'",
  );
}

describe('escapeHtml', () => {
  it.each([
    ['', ''],
    ['plain text', 'plain text'],
    ['<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'],
    ['a & b', 'a &amp; b'],
    ['&amp;', '&amp;amp;'],
    [`"double" 'single'`, '&quot;double&quot; &#39;single&#39;'],
    ['</pre><img src=x onerror=alert(1)>', '&lt;/pre&gt;&lt;img src=x onerror=alert(1)&gt;'],
    ['<![CDATA[x]]>', '&lt;![CDATA[x]]&gt;'],
    ['‮​\0\t\n', '‮​\0\t\n'],
  ])('%j', (input, expected) => {
    expect(escapeHtml(input)).toBe(expected);
  });

  it('leaves no raw markup characters, and decodes back to the input', () => {
    fc.assert(
      fc.property(
        fc.oneof(anyInput, fc.string({ unit: fc.constantFrom('&', '<', '>', '"', "'", 'a', ';') })),
        (text) => {
          const html = escapeHtml(text);
          expect(html).not.toMatch(/[<>"']/);
          expect(html).not.toMatch(/&(?!(amp|lt|gt|quot|#39);)/);
          expect(unescape(html)).toBe(text);
        },
      ),
      { numRuns: FUZZ_RUNS },
    );
  });
});
