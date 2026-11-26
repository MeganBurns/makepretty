import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { tokenize } from './lexer.js';

// Kept out of lexer.test.ts so this timing assertion is never run under v8 coverage instrumentation,
// which adds enough overhead on this hot path to blow any sane budget on its own (measured ~370ms
// against a 200ms budget). `npm run test` (coverage-gated) excludes this file via --exclude;
// `npm run test:perf` runs only this file, without coverage, and always enforces the budget below —
// there is no mode where the assertion is skipped, only a CI-specific budget (shared runners can be
// slower than a dev machine).
const PERF_BUDGET_MS = process.env.CI === 'true' ? 400 : 200;

describe('lexer / tokenize — performance', () => {
  it(`lexes 1 MB of input in under ${PERF_BUDGET_MS}ms`, () => {
    const big = 'index=main foo=bar '.repeat(60_000).slice(0, 1_000_000);
    const started = Date.now();
    let tokens: ReturnType<typeof tokenize> = [];
    expect(() => {
      tokens = tokenize(big);
    }).not.toThrow();
    const elapsed = Date.now() - started;
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.at(-1)?.end).toBe(big.length);
    expect(elapsed).toBeLessThan(PERF_BUDGET_MS);
  });
});
