import { describe, expect, it } from 'vitest';
import { format, minify, type FormatResult } from './format.js';
import {
  ABSOLUTE_BUDGET_MS,
  MAX_SCALING_RATIO,
  MB,
  SCALE_FACTOR,
  minMs,
} from './test-support/perf.js';

// Run by `npm run test:perf` only (no coverage); see test-support/perf.ts for the method.
// format() is timed end to end (lex, parse, print, verify), since that is what the UI calls.
//
// The formatter's checks differ from the lexer's and parser's in two ways, both to keep test:perf
// near 30 s (each call lexes twice, parses, prints and verifies, so 4 MB runs were costly):
// - Scaling uses 1 MB vs MB / SCALE_FACTOR (250 KB) instead of 4 MB vs 1 MB. The factor is still 4,
//   so linear code gives about 4x and O(n^2) about 16x, against the same limit of 8x.
// - The 1 MB absolute check reuses the scaling check's fastest-of-RUNS 1 MB time instead of timing
//   1 MB again. A single timed run is not enough: back when perf files ran in parallel, single 1 MB runs
//   were measured at 1,010-1,128 ms against the 1,000 ms limit while the fastest of 7 stayed well under.
const SMALL = MB / SCALE_FACTOR;

// Each case makes about 8 calls on 1 MB and 8 on 250 KB. The timeout only stops a hung test; the
// 1 MB limit and the ratio limit are what's asserted.
const FORMAT_TEST_TIMEOUT_MS = 60_000;

interface PerfCase {
  name: string;
  make: (size: number) => string;
  run: (text: string) => FormatResult;
}

/** Whole repeats only (at least `size` long): slicing could cut a paren pair and make format() refuse. */
function repeatTo(unit: string, size: number): string {
  return unit.repeat(Math.ceil(size / unit.length));
}

/** 49 nested subsearches (just under the parser's depth limit of 50), each with two commands. */
const deepUnit = `${'index=a [search index=b | fields id '.repeat(49)}${'] '.repeat(49)}| stats count `;

const cases: PerfCase[] = [
  {
    name: 'typical pipeline, one 1 MB line',
    make: (size) => repeatTo('index=main | eval x=if(a>1,"y","n") | stats count by host ', size),
    run: (text) => format(text),
  },
  {
    // One command with a huge comma list: the breakLongLists path on every item.
    name: 'one long eval list',
    make: (size) => `eval ${repeatTo('field_name=coalesce(a, b, "c"), ', size)}x=1`,
    run: (text) => format(text, { printWidth: 80 }),
  },
  {
    name: 'repeated depth-50 subsearches',
    make: (size) => repeatTo(deepUnit, size),
    run: (text) => format(text),
  },
  {
    name: 'minify of a typical pipeline',
    make: (size) =>
      repeatTo('index=main\n| eval x=if(a>1, "y", "n")\n| stats count by host\n', size),
    run: (text) => minify(text),
  },
];

describe('format — performance', () => {
  describe.each(cases)('$name', ({ make, run }) => {
    it(
      `1 MB fastest run under ${ABSOLUTE_BUDGET_MS}ms, and ${SMALL / 1000} KB → 1 MB scales under ${MAX_SCALING_RATIO}x`,
      () => {
        const small = make(SMALL);
        const one = make(MB);
        // The timed closures keep their last result, so correctness costs no extra calls.
        let smallResult: FormatResult | undefined;
        let oneResult: FormatResult | undefined;
        const tSmall = minMs(() => {
          smallResult = run(small);
        });
        const t1 = minMs(() => {
          oneResult = run(one);
        });
        expect(smallResult?.formatted, JSON.stringify(smallResult?.diagnostics.slice(0, 3))).toBe(
          true,
        );
        expect(oneResult?.formatted, JSON.stringify(oneResult?.diagnostics.slice(0, 3))).toBe(true);

        expect(t1, `fastest 1 MB time ${t1.toFixed(1)}ms`).toBeLessThan(ABSOLUTE_BUDGET_MS);
        const ratio = t1 / tSmall;
        expect(
          ratio,
          `${SMALL / 1000} KB min ${tSmall.toFixed(1)}ms, 1 MB min ${t1.toFixed(1)}ms, ratio ${ratio.toFixed(2)}`,
        ).toBeLessThan(MAX_SCALING_RATIO);
      },
      FORMAT_TEST_TIMEOUT_MS,
    );
  });
});
