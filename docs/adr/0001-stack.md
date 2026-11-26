# 0001. Stack

Status: Accepted · Date: 2026-11-25

## Context

We need a free, static, browser-only tool that is fast on cheap phones, works offline and is cheap to maintain.
The formatting engine should be reusable later (npm package, CLI, editor extensions).

## Decision

- TypeScript (strict), Vite, CodeMirror 6, hosted on GitHub Pages as a single page.
- npm workspaces: `packages/core` (pure TS, zero runtime deps, no DOM) and `packages/web` (the site).
- One hand-written lexer in `core` drives both highlighting (CodeMirror `StreamLanguage`) and formatting.
  No separate Lezer grammar or regex highlighter.
- Allowed runtime deps: `@codemirror/*` and `lz-string`. Anything else needs its own ADR.

## Consequences

- Highlighting and formatting can't disagree about tokens.
- `core` can be published or embedded elsewhere without changes.
- No server means no server-side features, ever; state lives in the URL fragment and local storage.
