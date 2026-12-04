import { describe, expect, it } from 'vitest';
import { tokenize, type Token } from './lexer.js';
import {
  ABSOLUTE_BUDGET_MS,
  MAX_SCALING_RATIO,
  MB,
  TEST_TIMEOUT_MS,
  medianMs,
} from './test-support/perf.js';

// Run by `npm run test:perf` only (no coverage); see test-support/perf.ts for the method.

interface PerfCase {
  name: string;
  make: (size: number) => string;
  check: (tokens: Token[], input: string) => void;
}

const cases: PerfCase[] = [
  {
    name: 'typical search terms',
    make: (size) => 'index=main foo=bar '.repeat(Math.ceil(size / 19)).slice(0, size),
    check: (tokens, input) => {
      expect(tokens.length).toBeGreaterThan(0);
      expect(tokens.at(-1)?.end).toBe(input.length);
    },
  },
  {
    // Worst case for the macro quote-skip loop (lexer.ts ~lines 305-320): a backtick immediately
    // followed by an unclosed double quote, with no closing quote or backtick anywhere in the
    // input. Both the inner quote-skip loop and the outer macro loop must each run to EOF exactly
    // once with no backtracking.
    name: 'unterminated backtick+quote (macro quote-skip)',
    make: (size) => '`"' + 'x'.repeat(size - 2),
    check: (tokens, input) => {
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.type).toBe('MACRO');
      expect(tokens[0]?.end).toBe(input.length);
    },
  },
];

describe('lexer / tokenize — performance', () => {
  describe.each(cases)('$name', ({ make, check }) => {
    it(
      `lexes 1 MB correctly, median under ${ABSOLUTE_BUDGET_MS}ms (catastrophic-regression guard)`,
      () => {
        const input = make(MB);
        let tokens: Token[] = [];
        expect(() => {
          tokens = tokenize(input);
        }).not.toThrow();
        check(tokens, input);

        const median = medianMs(() => tokenize(input));
        expect(median, `median 1 MB time ${median.toFixed(1)}ms`).toBeLessThan(ABSOLUTE_BUDGET_MS);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      `scales linearly: 2 MB takes under ${MAX_SCALING_RATIO}x as long as 1 MB`,
      () => {
        const one = make(MB);
        const two = make(2 * MB);
        const t1 = medianMs(() => tokenize(one));
        const t2 = medianMs(() => tokenize(two));
        const ratio = t2 / t1;
        expect(
          ratio,
          `1 MB median ${t1.toFixed(1)}ms, 2 MB median ${t2.toFixed(1)}ms, ratio ${ratio.toFixed(2)}`,
        ).toBeLessThan(MAX_SCALING_RATIO);
      },
      TEST_TIMEOUT_MS,
    );
  });
});
