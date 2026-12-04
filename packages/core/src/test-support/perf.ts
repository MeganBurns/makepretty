import { performance } from 'node:perf_hooks';

// Shared perf harness for *.perf.test.ts (lexer, parser). Kept out of the coverage-gated `npm run test`
// run: v8 instrumentation adds a lot of overhead on hot paths. `npm run test:perf` runs these alone.
//
// Audit TEST-1: a single cold `Date.now()` measurement against a tight wall-clock budget flaked
// (more than 2x variance from JIT warm-up and scheduler noise). So each case has two checks:
//
// 1. Catastrophic guard: the median of 5 warm runs on 1 MB must be under ABSOLUTE_BUDGET_MS.
//    This limit is deliberately generous. It only catches a collapse, not a small slowdown.
// 2. Scaling: median(2 MB) / median(1 MB) must be under MAX_SCALING_RATIO. Linear code gives
//    about 2x and O(n^2) gives about 4x. Because it's a ratio, it doesn't depend on machine speed.
export const ABSOLUTE_BUDGET_MS = 1000;
export const MAX_SCALING_RATIO = 3;
export const RUNS = 5;
export const MB = 1_000_000;
export const TEST_TIMEOUT_MS = 30_000;

/** One untimed warm-up call, then the median of `runs` timed calls, in milliseconds. */
export function medianMs(fn: () => unknown, runs = RUNS): number {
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
