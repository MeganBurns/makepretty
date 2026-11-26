import { defineConfig } from 'vitest/config';

// v8 coverage instrumentation adds enough overhead to blow lexer.test.ts's own "1 MB in under
// 200ms" perf budget. Flag it here, in the main process before test workers spawn (workers
// inherit process.env), so that one test can skip just its timing assertion when coverage is on,
// without weakening the budget for a plain `vitest run`.
if (process.argv.includes('--coverage')) {
  process.env.VITEST_COVERAGE_ENABLED = 'true';
}

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'packages/*/build/**/*.test.ts',
      'tests/**/*.test.{ts,mjs}',
    ],
    coverage: {
      provider: 'v8',
      // CLAUDE.md §4: core is the only package with a coverage gate so far — it's the pure-TS
      // engine with no DOM, so v8 instrumentation has nothing else in the module graph to inflate
      // or deflate the numbers. Extend this (or add a second scoped block) once web has real source.
      include: ['packages/core/src/**/*.ts'],
      exclude: ['packages/core/src/**/*.test.ts'],
      thresholds: {
        lines: 95,
        branches: 90,
      },
    },
  },
});
