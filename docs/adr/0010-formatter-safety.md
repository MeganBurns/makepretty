# 0010. Formatter safety: gap-preserving verify, keyword-case scope, refusal and fallback

Status: Accepted · Date: 2026-12-04

## Context

Step 2.2 adds `printer.ts`, `verify.ts` and `format.ts` (`format()`, `minify()`). CLAUDE.md §1.1 and §5
require that formatting never changes a query's meaning, and that unverified output is never shown. The
§5 invariant compares tokens with whitespace removed. That alone is not enough: `"x" "y"` → `"x""y"`
still lexes as two STRING tokens, but Splunk may read the touching form differently. Some gap changes
are harmless (`if(a, b)` → `if(a,b)`), but telling them apart would need every command's grammar. So
the check needs a rule about whitespace too.

## Decision

**verify(input, output)** re-lexes both texts in one linear, non-recursive pass and requires:

1. **Same tokens.** The non-whitespace tokens (COMMENT included) are equal by type and value. The only
   allowed difference is the case of a `by`/`as`/`over`/`where` KEYWORD, and only when
   `keywordCase ≠ preserve`. `OUTPUT`/`OUTPUTNEW` and booleans are never re-cased.
2. **Same gaps.** At every boundary between two consecutive non-whitespace tokens, whitespace is present
   in the output exactly when it was in the input, except at structural boundaries: either side of `|`,
   just after `[`, just before `]`. Splunk splits the pipeline on those tokens, so whitespace there can't
   change meaning. Leading and trailing whitespace of the whole text is free.

**The printer is built to the same rule** (it shares `isStructural()` with verify). It only picks a
kind for each existing gap (one space, or a line break plus indent). It adds or removes gaps only at
structural boundaries, and it never reorders tokens. Lists and `case()` break only at existing gaps.

**Refusal.** `format()` refuses, returning the original text plus `not-formatted-unbalanced`, when the
parser reports anything other than `missing-command-name` (unclosed or unexpected brackets or parens,
the depth limit). An unbalanced query has no tree that matches how Splunk reads it, so any layout would
be a guess. The parser's `too-many-diagnostics` summary entry doesn't block by itself, so 200
empty pipe segments still format. But the parser counts the problems it omits past the cap by kind,
and if any of them would block, `format()` refuses with `not-formatted-too-many` ("too many problems
to format safely"), placed at the summary entry. `minify()` has no such gate: it only collapses whitespace runs, which never touches
structure.

**Fallback.** If verify fails, `format()` and `minify()` return the original text unchanged with
`verify-failed`. Any exception returns the original with `internal-error`. Both use the message
"Couldn't format safely — please report this query." Diagnostics carry only fixed text and positions,
never query text, and a caught error's message is dropped. Neither function ever throws.
`normalizeOptions()` treats options as untrusted (own known keys only, each value checked).

**Idempotence by construction.** Every layout decision depends only on:

- the token sequence;
- where gaps are;
- which gaps next to a comment contained a newline;
- flat (single-line) widths computed from those.

A second pass sees all of these unchanged. Gaps elsewhere were only re-kinded, and newlines away from
comments don't feed any decision. So `format(format(x)) === format(x)`.

## Consequences

- The formatter can be less pretty than a free-whitespace one would be: `a=b,c=d` is never spaced out,
  and a list without gaps never breaks. In exchange, meaning-preservation doesn't depend on knowing
  every command's grammar.
- The fast-check properties check all four §5 invariants with a test-local oracle (not `verify()`
  itself). They also check that well-formed generated queries always format, so a printer bug can't
  hide behind the fallback. `format.fallback.test.ts` forces both fallback paths with mocks.
- Perf: verify reuses `format()`'s input tokens. A 1 MB query formats in about 0.4 s.
  `format.perf.test.ts` (in `npm run test:perf`) uses the shared harness's limits, measured more
  cheaply than the lexer's and parser's: the fastest 1 MB run must be under 1,000 ms, and the ratio of
  1 MB to 250 KB must be below 8.

## Amendment (2026-12-08, step 2.3 fixtures)

- **Comment macros.** For layout only, a MACRO that starts exactly with `` `comment( `` (case-sensitive)
  counts as a comment: a newline next to it is kept as a line break (FORCED), it stays on a comma's
  line, and it doesn't push the command's first word to continuation indent. The lexer still emits
  MACRO (it never special-cases a macro by name) and the parser still treats it as an ordinary arg, so
  an own-line comment macro before a `|` stays with the previous command. `verify()` is unchanged: the
  only effect is keeping an existing gap as a line break. Idempotence holds because the decision still
  depends only on tokens and on newlines next to them.
- **STYLE_VERSION policy.** `STYLE_VERSION` stayed 1 until the first public release with the Format
  button, because no user had seen formatter output, so layout fixes needed no bump. **Style v1 was
  released with 1.0.0** (see the amendment below).

## Amendment (2026-12-08, clause breaks)

- **Rule.** With `breakLongLists` on, a command whose single-line form (plus indent) is longer than
  `printWidth` breaks before each top-level `where`/`by`/`over` KEYWORD that had a gap before it, and in
  `tstats` also before `from`. Continuation lines are at the command's level + 1. Not applied in `search`,
  `where`, `eval` or `fieldformat` (the same set that is never re-cased), where these words can be search
  terms or field names, nor next to an operator (`by=1`). Layout rules: `docs/style-guide.md`.
- **`from` stays a WORD** (ADR 0005). The printer matches it by value, case-insensitively, and only in
  `tstats`, the one dictionary command with a `from datamodel=…` clause. The lexer is unchanged.
- **Safety.** A clause break only re-kinds an existing gap as a line break, so `verify()` is unchanged.
  Idempotence holds: the decision depends only on the token, its neighbours, gap presence and the
  command's flat width, all of which a second pass sees unchanged.
- **No STYLE_VERSION bump.** Pre-launch policy above. This changes the expected output of two existing
  fixtures (`tstats-summariesonly`, `tstats-process-macros`).
- Base-search filling (wrapping a long first search command) is out of scope.

## Amendment (2026-12-12, style v1 released)

- **Style v1 is released** with makepretty 1.0.0. The pre-launch policy above no longer applies.
- **From here, any change to existing formatted output bumps `STYLE_VERSION`**, including a change to the expected
  output of an existing fixture in `tests/fixtures/`, and gets a CHANGELOG entry. The commit is `feat(core)!:`
  (CLAUDE.md §5, §14).
- Adding new fixtures, or making a search that used to be refused (returned unchanged) format safely, needs no bump:
  no output a user could already have committed changes.
