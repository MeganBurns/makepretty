# 0008. Parser tree: lossless, iterative, with a Group node

Status: Accepted · Date: 2026-12-04

## Context

Step 2.1 adds `packages/core/src/parser.ts`, which turns `tokenize()` output into the CLAUDE.md §5
tree that the printer, `verify()` and `minify()` (Step 2.2) will build on. The tree has to:

- never throw, and recover from unbalanced brackets and parens with positioned diagnostics;
- be **lossless**, so whitespace, newlines and comments are never dropped (safety invariant 1 needs
  this, and a lossy tree would force the printer to re-derive comments from positions);
- run in O(n) and survive 10,000 nested `[` or `(` without a stack overflow (depth limit 50).

## Decision

**Shape.** `Pipeline = Command[]`. A `Command` has `isFirst`, `leading`, `pipe`, `beforeName`,
`name`, `nameToken` and `args`. Flattening a command in that field order reproduces its tokens. A
`Node` is a `Token`, a `Subsearch { open, pipeline, close }`, a `FuncCall { name, open, args: Node[][],
commas, close }`, or a **`Group { open, children, close }`**. `flatten()` is the exact inverse of
`parse()`: `flatten(parse(t).pipeline)` deep-equals `t`, which is checked by fast-check and on every
tricky input.

- **Group node.** §5 had no node for bare parentheses (`NOT (a OR b)`). Using `FuncCall` with a
  null name would have split boolean groups on commas and made the printer special-case it. Group
  is a fourth kind, and §5 is updated to match.
- **FuncCall needs adjacency.** A WORD whose `end` equals the `(`'s `start` is a call: `if(`,
  `count(`, `null()`. Anything else (`if (`, `NOT (`) is a Group. Commas split only call arguments,
  and `args.length === commas.length + 1` always holds (`f()` is `args: [[]]`).
- **Trivia placement.** WHITESPACE, NEWLINE and COMMENT tokens at command level are held back until
  the next token:
  - Before a significant token, they join the current command's `args`.
  - Before a top-level `|`, they become the next command's `leading`. A comment on its own line
    before `| stats` therefore belongs to `stats`, which is where a reader expects it.
  - At `]` or end of input, they stay in the last command's `args`.
  - Inside parens they go straight into the current segment.
- **First command without a leading pipe.** In Splunk this is always an implicit `search`. For
  formatting pasted snippets (`eval x=…`, `stats count by host`), the first significant WORD or
  KEYWORD names the command when `isCommand()` knows it and the next significant token is not `=`.
  Otherwise the command is an implicit search (`name: 'search'`, `nameToken: null`). This only
  affects layout. Tokens never change, so meaning is safe either way.
- **Name after a pipe.** The first significant WORD, KEYWORD (`where`) or MACRO is the name, whatever
  it is, so unknown commands pass through. Anything else gives `name: ''` and a `missing-command-name`
  diagnostic at the pipe.
- **Recovery.**
  - A `|` or `]` met while parens are open closes those parens (`close: null`, `unclosed-paren`),
    since Splunk splits on pipes outside quotes and brackets.
  - A `)` with no open paren in the current subsearch is a plain token (`unexpected-rparen`). It
    never closes a subsearch.
  - A `]` with no open subsearch is a plain token (`unexpected-rbracket`).
  - At end of input, everything still open is closed with `close: null` and an `unclosed-*`
    diagnostic at its opener.
- **Depth limit 50, iterative.** `parse()` is one loop with an explicit frame stack. An opener that
  would nest a 51st container stays a plain token, with one `depth-limit` diagnostic. From there to
  the point where its openers and closers balance (a counter), every token, pipes included, is plain.
  Parsing then resumes normally. `flatten()` and test helpers recurse, which is safe because
  `parse()` caps depth at 50.
- **Diagnostics.** Each one is `{ code, message, start, end }`, using the offending token's span.
  They are sorted by position and capped at 100. Past the cap the parser only counts, then adds one
  `too-many-diagnostics` entry ("...and K more problems"), placed at the first omitted token, so a
  1 MB run of `)` can't produce a million objects. `ParseResult.omitted` counts the omitted problems by
  kind (one fixed object), so a caller can still tell whether any of them matters. Messages are fixed text (plus that count) and
  **never include query text**, so they are safe to put in diagnostics reports (§6 Privacy, §10
  error boundary).

## Consequences

- The printer gets every comment and newline in a predictable slot, and `verify()` can compare
  `flatten()` output against the lexer's tokens directly.
- `Command` carries more fields than §5's sketch (`leading`, `pipe`, `beforeName`, `nameToken`).
  This is the price of losslessness.
- The dictionary rule means adding a command to `commands.yaml` can change how a snippet that starts
  with that word is laid out. It can never change its tokens.
- In the depth-overflow region, nothing past level 50 is structured: such input is formatted as
  flat tokens. That is acceptable for pathological input, and the diagnostic says so.
- Perf: `parser.perf.test.ts` uses the lexer's harness (moved to `src/test-support/perf.ts`) with a
  1 MB absolute guard and a 2 MB/1 MB ratio below 3.
- `src/test-support/` may use Node, so it is exempt from core's Node-import ban. In exchange, ESLint
  bans every shipped core file from importing it, statically or with `import()` (eslint.core-bans.js,
  proven by tests/core-node-import-ban.test.mjs). `check-dist.ts` fails the build if it ever shows
  up in `packages/core/dist`.
