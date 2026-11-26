# 0002. No UI framework

Status: Accepted · Date: 2026-11-25

## Context

The UI is a toolbar, a settings drawer and an editor. We have a 200 KB compressed JS budget and want few dependencies
and as few places as possible where HTML could be injected.

## Decision

Plain DOM APIs (`createElement`, `textContent`) and plain CSS with custom properties (`--bg`, `--fg`, `--tok-*`).
No UI or CSS framework. If the settings UI becomes complex, Preact is the only candidate, and adopting it needs a new ADR.

## Consequences

- Smaller bundle and dependency tree; nothing to upgrade.
- Some hand-written DOM code; keep it small and tested.
- Every text output goes through `textContent` or CodeMirror, which ESLint enforces.
