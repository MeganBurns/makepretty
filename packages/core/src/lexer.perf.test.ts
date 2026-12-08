import { describe, expect, it } from 'vitest';
import { tokenize, type Token } from './lexer.js';
import {
  ABSOLUTE_BUDGET_MS,
  LARGE_SCALE_BASE,
  MAX_SCALING_RATIO,
  MB,
  SCALE_FACTOR,
  TEST_TIMEOUT_MS,
  minMs,
} from './test-support/perf.js';

// Run by `npm run test:perf` only (no coverage); see test-support/perf.ts for the method.

interface PerfCase {
  name: string;
  make: (size: number) => string;
  check: (tokens: Token[], input: string) => void;
  /** Smaller input of the scaling check (the larger is SCALE_FACTOR times it). Default 1 MB. */
  scaleBase?: number;
}

const cases: PerfCase[] = [
  {
    name: 'typical search terms',
    scaleBase: LARGE_SCALE_BASE,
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
    scaleBase: LARGE_SCALE_BASE,
    make: (size) => '`"' + 'x'.repeat(size - 2),
    check: (tokens, input) => {
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.type).toBe('MACRO');
      expect(tokens[0]?.end).toBe(input.length);
    },
  },
];

describe('lexer / tokenize — performance', () => {
  describe.each(cases)('$name', ({ make, check, scaleBase = MB }) => {
    const baseMb = scaleBase / MB;
    const bigMb = SCALE_FACTOR * baseMb;
    it(
      `lexes 1 MB correctly, fastest run under ${ABSOLUTE_BUDGET_MS}ms (catastrophic-regression guard)`,
      () => {
        const input = make(MB);
        let tokens: Token[] = [];
        expect(() => {
          tokens = tokenize(input);
        }).not.toThrow();
        check(tokens, input);

        const best = minMs(() => tokenize(input));
        expect(best, `fastest 1 MB time ${best.toFixed(1)}ms`).toBeLessThan(ABSOLUTE_BUDGET_MS);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      `scales linearly: ${bigMb} MB takes under ${MAX_SCALING_RATIO}x as long as ${baseMb} MB`,
      () => {
        const base = make(scaleBase);
        const big = make(SCALE_FACTOR * scaleBase);
        const tBase = minMs(() => tokenize(base));
        const tBig = minMs(() => tokenize(big));
        const ratio = tBig / tBase;
        expect(
          ratio,
          `${baseMb} MB min ${tBase.toFixed(1)}ms, ${bigMb} MB min ${tBig.toFixed(1)}ms, ratio ${ratio.toFixed(2)}`,
        ).toBeLessThan(MAX_SCALING_RATIO);
      },
      TEST_TIMEOUT_MS,
    );
  });
});
