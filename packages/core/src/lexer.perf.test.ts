import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { tokenize, type Token } from './lexer.js';

// Kept out of lexer.test.ts so these timings are never taken under v8 coverage instrumentation,
// which adds a lot of overhead on this hot path. `npm run test` (coverage-gated) excludes this file
// via --exclude; `npm run test:perf` runs only this file, without coverage, locally and in CI.
//
// Audit TEST-1: a single cold `Date.now()` measurement against a tight wall-clock budget flaked
// (more than 2x variance from JIT warm-up and scheduler noise). So each case now has two checks:
//
// 1. Catastrophic guard: the median of 5 warm runs on 1 MB must be under ABSOLUTE_BUDGET_MS.
//    This limit is deliberately generous. It only catches a collapse, not a small slowdown.
// 2. Scaling: median(2 MB) / median(1 MB) must be under MAX_SCALING_RATIO. Linear code gives
//    about 2x and O(n^2) gives about 4x. Because it's a ratio, it doesn't depend on machine speed.
const ABSOLUTE_BUDGET_MS = 1000;
const MAX_SCALING_RATIO = 3;
const RUNS = 5;
const MB = 1_000_000;
const TEST_TIMEOUT_MS = 30_000;

/** One untimed warm-up call, then the median of `runs` timed calls, in milliseconds. */
function medianMs(fn: () => unknown, runs = RUNS): number {
  fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    fn();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)] ?? Number.POSITIVE_INFINITY;
}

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
