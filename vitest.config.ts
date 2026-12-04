import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // @makepretty/core's package.json "exports" only has a "default" condition pointing at
      // ./dist/index.js, which doesn't exist until `tsc -b` runs. Vitest has no build step before
      // tests, so without this alias every import of '@makepretty/core' (including vi.mock(...)
      // and its importOriginal()) fails to resolve on a clean checkout. Same problem and same fix
      // as packages/web/vite.config.ts's import of '../core/src/index.ts' — see docs/adr/0007.
      '@makepretty/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
    },
  },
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
      // *.test.ts: not source under test. generated/: compiled data literal, not hand-written logic.
      exclude: ['packages/core/src/**/*.test.ts', 'packages/core/src/generated/**'],
      thresholds: {
        lines: 95,
        branches: 90,
      },
    },
  },
});
