# 0014. Lighthouse with the `lighthouse` package, not `@lhci/cli`

Status: Accepted · Date: 2026-12-11

## Context

CLAUDE.md §7 sets Lighthouse scores. The plan was `lhci autorun`, but `@lhci/cli` 0.16.1 pulls in about 289
packages (a web server, prompts, proxy handling), and §6a says dev tooling is the biggest attack surface.

## Decision

- Dev dependency `lighthouse` 13.7.0: 69 packages added, no install scripts, licences all on the
  `dependency-review` allowlist.
- `scripts/lighthouse.mjs` (still `npm run lhci`) serves `dist` with gzip, as GitHub Pages does, runs each page
  three times on the mobile preset and compares the median with the budgets. `vite preview` doesn't
  compress, so its scores would be too low.
- Chrome is started through Playwright, which we already have: the system Chrome if there is one (CI's plain
  runner), otherwise Playwright's own.
- 404.html isn't measured: it is `noindex` on purpose, which lowers its SEO score.
- Nothing is uploaded. Reports stay in `.lighthouseci/`, kept as a CI artifact on failure.

## Consequences

- `npm run verify` takes about 90 seconds longer.
- No score history. If we ever want one, reconsider `@lhci/cli`.
