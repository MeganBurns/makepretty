import { performance } from 'node:perf_hooks';

// Shared perf harness for *.perf.test.ts (lexer, parser). Kept out of the coverage-gated `npm run test`
// run: v8 instrumentation adds a lot of overhead on hot paths. `npm run test:perf` runs these alone.
//
// Audit TEST-1: a single cold `Date.now()` measurement against a tight wall-clock budget flaked
// (more than 2x variance from JIT warm-up and scheduler noise). So each case has two checks:
//
// 1. Catastrophic guard: the fastest of RUNS warm runs on 1 MB must be under ABSOLUTE_BUDGET_MS.
//    This limit is deliberately generous. It only catches a collapse, not a small slowdown.
// 2. Scaling: min(SCALE_FACTOR MB) / min(1 MB) must be under MAX_SCALING_RATIO. With a factor of 4,
//    linear code gives about 4x and O(n^2) about 16x, so a limit of 8x leaves room for noise on
//    both sides. Because it's a ratio, it doesn't depend on machine speed.
//
// Why the minimum, not the median: noise (GC pauses, other processes) only ever adds time, so the
// fastest run is the best estimate of the real cost. A 1-vs-2 MB median ratio with a 3x limit
// flaked in CI (3.08 on a linear case) because 2x and 4x are too close to tell apart under noise.
//
// Two more noise controls, after the lexer's "typical search terms" case flaked in CI at 9.03
// (1 MB 29.9 ms, 4 MB 269.9 ms) on a 2-core runner:
// - `npm run test:perf` runs the perf files one after another (--no-file-parallelism), so they
//   don't compete for CPU.
// - Cases whose 1 MB time is only tens of ms (the lexer's) scale from LARGE_SCALE_BASE instead of
//   1 MB (4 MB vs 16 MB, still a factor of 4), so timings sit well above GC and scheduler noise.
//   The 1 MB catastrophic guard is unchanged. The parser's cases stay at 1 vs 4 MB: at 16 MB their
//   token arrays pushed the process past 3 GB and GC pressure itself broke linearity.
export const ABSOLUTE_BUDGET_MS = 1000;
export const SCALE_FACTOR = 4;
export const MAX_SCALING_RATIO = 8;
export const RUNS = 7;
export const MB = 1_000_000;
export const LARGE_SCALE_BASE = 4 * MB;
export const TEST_TIMEOUT_MS = 30_000;

/** One untimed warm-up call, then the fastest of `runs` timed calls, in milliseconds. */
export function minMs(fn: () => unknown, runs = RUNS): number {
  fn();
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    fn();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}
