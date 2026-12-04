# 0007. Vitest resolves `@makepretty/core` from source, not from `dist`

Status: Accepted · Date: 2026-12-04

## Context

`packages/core/package.json`'s `exports` map has one condition Vite/Vitest will honor:
`"default": "./dist/index.js"`. `packages/core/dist` is gitignored and only exists after `tsc -b`
runs. Vitest has no build step of its own before tests run — the root `test` script
(`vitest run ...`) never builds `core` first.

This surfaced as a real failure: `.github/workflows/deploy.yml`'s `build` job runs `npm run test`
with no prior `typecheck`/`build` step, so `@makepretty/core` couldn't resolve and every import of
it — including `vi.mock('@makepretty/core', ...)` and its `importOriginal()` in
`packages/web/src/editor/highlight.test.ts` — failed with "Failed to resolve entry for package
@makepretty/core". `.github/workflows/ci.yml`'s `check` job happened to pass on the same commit
only because its `typecheck` step (`tsc -b`) runs before `test` and incidentally builds
`packages/core/dist` as a side effect of the TS project-reference build — an accidental coupling,
not a guarantee, and one that would break just as easily if `typecheck` were ever reordered or
removed there too.

This is the same underlying limitation `packages/web/vite.config.ts` already works around: its
comment (lines 6-9) explains why that file imports `../core/src/index.ts` directly instead of
`@makepretty/core`, so Vite's own config doesn't need `dist` to exist just to run `vite preview` on
an already-built `packages/web/dist`. That workaround was never extended to Vitest or to the test
files themselves.

## Decision

Add a `resolve.alias` entry to the root `vitest.config.ts` mapping `@makepretty/core` to the
absolute path of `packages/core/src/index.ts`. This is the only Vitest config in the repo (no
`vitest.workspace.ts`, no per-package overrides), so one alias entry covers every test file.

Everything else is left untouched:
- `packages/core/package.json`'s `exports` map is unchanged — production builds still resolve
  `@makepretty/core` through `dist`, built by `tsc -b` in the `build` script before `vite build`
  runs.
- No test content changes. The alias affects module resolution only, so `vi.mock`'s
  `importOriginal()` and every plain `import` of `@makepretty/core` now resolve the same real
  source Vite's own resolver already loads for everything else — arguably more faithful than
  resolving a possibly-stale `dist`, not weaker.

Separately, `ci.yml`'s `check` job and `deploy.yml`'s `build` job now both call one shared
`npm run ci:check` script (`test && build && size`) for the steps that must behave identically,
instead of three separately-listed, separately-orderable steps in each file. This doesn't fix the
resolution problem by itself, but it removes the specific kind of silent drift that let the two
jobs diverge without either workflow file visibly disagreeing with the other.

## Consequences

- Vitest no longer depends on build order or on any other script having run first.
  `packages/web/src/editor/highlight.test.ts` and any future test importing `@makepretty/core`
  pass on a clean checkout with `npm ci` then `npm run test` alone — no `typecheck`/`build` needed.
- There are now two independent, documented workarounds for the same `exports`-map limitation:
  `packages/web/vite.config.ts`'s direct source import (config-loading time) and this ADR's
  Vitest alias (test time). A future change to `packages/core/package.json`'s `exports` map should
  check both.
- `.claude/commands/phase-check.md` runs a second clean-state pass (deploy's job order: `ci:check`
  with no prior `typecheck`) specifically to catch a regression of this bug before it reaches CI.
