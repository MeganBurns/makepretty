import { describe, expect, it } from 'vitest';
import { tokenize, type Token } from './lexer.js';
import { MAX_DIAGNOSTICS, flatten, parse, type ParseResult } from './parser.js';
import {
  ABSOLUTE_BUDGET_MS,
  MAX_SCALING_RATIO,
  MB,
  SCALE_FACTOR,
  TEST_TIMEOUT_MS,
  minMs,
} from './test-support/perf.js';

// Run by `npm run test:perf` only (no coverage); see test-support/perf.ts for the method.
// Only parse() is timed: tokens are produced once up front, so lexer time doesn't hide a parser regression.

interface PerfCase {
  name: string;
  make: (size: number) => string;
  check: (result: ParseResult, tokens: Token[]) => void;
}

function repeatTo(unit: string, size: number): string {
  return unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
}

const cases: PerfCase[] = [
  {
    name: 'typical pipeline with calls',
    make: (size) => repeatTo('index=main | eval x=if(a>1,"y","n") | stats count by host ', size),
    check: (result) => {
      expect(result.pipeline.length).toBeGreaterThan(1000);
    },
  },
  {
    // Worst case for the depth-limit region: 50 real subsearches, then a flat run to EOF.
    name: 'deep nesting overflow "[" x n',
    make: (size) => '['.repeat(size),
    check: (result) => {
      expect(result.diagnostics.some((d) => d.code === 'depth-limit')).toBe(true);
    },
  },
  {
    // Every token is a stray closer: exercises the diagnostic cap on every iteration.
    name: 'stray closers ")" x n',
    make: (size) => ')'.repeat(size),
    check: (result, tokens) => {
      expect(result.diagnostics).toHaveLength(MAX_DIAGNOSTICS + 1);
      expect(result.diagnostics.at(-1)?.message).toContain(
        ` ${tokens.length - MAX_DIAGNOSTICS} more problems`,
      );
    },
  },
];

describe('parser / parse — performance', () => {
  describe.each(cases)('$name', ({ make, check }) => {
    it(
      `parses 1 MB correctly, fastest run under ${ABSOLUTE_BUDGET_MS}ms (catastrophic-regression guard)`,
      () => {
        const tokens = tokenize(make(MB));
        const result = parse(tokens);
        check(result, tokens);
        expect(flatten(result.pipeline)).toHaveLength(tokens.length);

        const best = minMs(() => parse(tokens));
        expect(best, `fastest 1 MB time ${best.toFixed(1)}ms`).toBeLessThan(ABSOLUTE_BUDGET_MS);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      `scales linearly: ${SCALE_FACTOR} MB takes under ${MAX_SCALING_RATIO}x as long as 1 MB`,
      () => {
        const one = tokenize(make(MB));
        const big = tokenize(make(SCALE_FACTOR * MB));
        const t1 = minMs(() => parse(one));
        const tBig = minMs(() => parse(big));
        const ratio = tBig / t1;
        expect(
          ratio,
          `1 MB min ${t1.toFixed(1)}ms, ${SCALE_FACTOR} MB min ${tBig.toFixed(1)}ms, ratio ${ratio.toFixed(2)}`,
        ).toBeLessThan(MAX_SCALING_RATIO);
      },
      TEST_TIMEOUT_MS,
    );
  });
});
