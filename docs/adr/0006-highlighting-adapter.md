# 0006. Highlighting adapter: decorations from `tokenize()`, not `StreamLanguage`

Status: Accepted · Date: 2026-12-03

## Context

CLAUDE.md §4 requires one lexer for both formatting and highlighting: CodeMirror 6 highlighting
must be built on `@makepretty/core`'s `tokenize()`, never a second grammar or regex highlighter.
CodeMirror 6 offers two natural ways to turn tokens into highlighting: `StreamLanguage`
(`@codemirror/language`), built around a resumable `token(stream, state)` call made once per
line, or a plain decoration layer (`Decoration.mark` ranges) built from whatever tokenizer you
already have.

`tokenize()` is a pure, synchronous function that takes the whole document and returns a flat
`Token[]` with absolute offsets. It has no per-line restart state — it isn't written as a
resumable stream, and shouldn't be, since the lexer's own correctness (verified by
`lexer.test.ts`'s tricky-input cases and fast-check fuzzing) depends on scanning the document as
one string: an unclosed string or a triple-backtick comment correctly runs to end-of-input,
nested subsearch brackets are just flat tokens, and dashboard tokens (`$...$`) are never split.

## Decision

Build highlighting as two `StateField`s (`packages/web/src/editor/highlight.ts`,
`hiddenChars.ts`) that call `tokenize()` / `findHiddenChars()` on the full document text and
produce a `DecorationSet` via `RangeSetBuilder`, recomputing only when `tr.docChanged`. No
`StreamLanguage`, no Lezer grammar.

- **Multi-line tokens need no special-casing.** `Decoration.mark` ranges may span multiple lines,
  so a token that runs from an unclosed quote to end-of-document, or a long triple-backtick
  comment, becomes one decoration exactly matching the token's `start`/`end` — the same object
  the lexer already produced.
- **Recomputation is synchronous, not debounced.** `tokenize()` is proven linear-time (the perf
  test budgets ~1 MB well under a second — and 1 MB is the editor's own hard input limit), and
  this tool's real usage is pasting one search query and clicking Format, not continuously typing
  into a huge document. A `StateField` update runs inside the same transaction that changed the
  document, which is simpler to reason about and test than an async/debounced `ViewPlugin` with
  its own timer and a forced empty `dispatch()` to flush decorations. If profiling of real usage
  later shows typing lag on very large pastes, this can be swapped for a debounced `ViewPlugin`
  without changing `classifyToken`/`findHiddenChars`, which are pure and already unit-tested
  independently of CodeMirror.
- **Command classification is lexer-only, not parser-aware.** A `WORD` token counts as "in command
  position" if it's the first significant token overall or the first after a `PIPE`
  (`computeCommandPositions` in `highlight.ts`), then `getCommand`/`isCommand` decide its category,
  deprecated marking, or the neutral "unknown command" class. This is a heuristic, not the real
  `Pipeline` tree (step 2's parser) — a `COMMENT` between a pipe and the command name is skipped
  correctly, but a `MACRO` in that position is not (rare in practice; the parser will handle this
  precisely with real argument structure).
- **Hidden-character detection (`findHiddenChars`) lives in `@makepretty/core`**, not in the web
  editor module, even though it's only wired up here so far: it's pure text scanning with zero DOM,
  so it stays reusable for a future CLI and for the step-4 "fix" button, consistent with core's
  "stay portable" rule.

## Consequences

- No `@codemirror/language`/Lezer parsing API is ever called by our code — `@codemirror/language`
  is present only as a transitive dependency of `@codemirror/commands` (for `indentWithTab`'s
  indent-unit logic), not something we write a grammar against.
- `@lezer/common`, `@lezer/highlight`, `@lezer/lr`, `style-mod`, `w3c-keyname`, `crelt`, and
  `@marijn/find-cluster-break` are accepted the same way: mandatory transitive dependencies of the
  approved `@codemirror/*` packages (CLAUDE.md §4's allowed-deps list), not separate choices of
  our own — you cannot install `@codemirror/view` or `@codemirror/commands` without them.
- Highlighting and the eventual formatter's `verify()` (step 2) both read from the same
  `tokenize()` output, so a lexer bug fix or new token type is visible in both places with no
  duplicated logic to keep in sync.
- The command-position heuristic above is a known, accepted limitation until the parser lands;
  `highlight.test.ts` documents the comment-skipping behavior and the macro edge case explicitly.
