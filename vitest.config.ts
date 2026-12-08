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
      // Two gates (CLAUDE.md §4): core, the pure-TS engine, held near 100%; and web, held to a modest
      // floor. Glob-keyed thresholds are checked per package, so web's lower numbers never dilute
      // core's.
      include: ['packages/core/src/**/*.ts', 'packages/web/src/**/*.ts'],
      // *.test.ts: not source under test. generated/: compiled data literal, not hand-written logic.
      // test-support/: shared test-only code, never shipped. web/src/main.ts: the entry point, which
      // only runs in a browser (covered by the Playwright suite).
      exclude: [
        'packages/*/src/**/*.test.ts',
        'packages/core/src/generated/**',
        'packages/*/src/test-support/**',
        'packages/web/src/main.ts',
      ],
      thresholds: {
        // Ratcheted to ~1 point BELOW achieved coverage (measured 2026-12-08: 100% functions, 99.55%
        // statements, 99.75% lines, 98.72% branches = 619/627). Every reachable branch is hit by
        // deterministic tests, so fast-check's random inputs no longer move the number between runs.
        // The 8 uncovered branches are defensive fallbacks (printer.ts's `flags[t.start] ?? 0` is
        // unreachable; the rest are parser/format guards). A trivial refactor shouldn't fail CI but a
        // real regression does. Ratchet up again as coverage grows; never lower without a reason in
        // the PR. Note: core has only ~16 functions, so functions: 98 in practice means every
        // function is hit.
        'packages/core/src/**/*.ts': {
          statements: 98,
          lines: 98,
          functions: 98,
          branches: 97.5,
        },
        // ~2 points below achieved (measured 2026-12-08 after share links: 67.71% statements,
        // 68.32% lines, 50.35% functions, 71.08% branches; was 46/47.67/37.77/49.78). The pure modules
        // (copy formats, palette, settings, state, shortcuts, cursor, highlighting, share/lz/redact)
        // are unit-tested in Node; the rest is DOM wiring (ui/*, editor mounting) that Vitest has no
        // DOM for and the Playwright suite covers instead. Ratchet up as DOM-free logic moves out of
        // the wiring; never lower without a reason.
        'packages/web/src/**/*.ts': {
          statements: 65,
          lines: 66,
          functions: 48,
          branches: 69,
        },
      },
    },
  },
});
