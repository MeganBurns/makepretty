# 0004. Boolean operator case sensitivity is uniform across contexts

Status: Accepted · Date: 2026-11-26

## Context

CLAUDE.md §5 says the lexer's `BOOLEAN` token covers `AND OR NOT XOR`, that "in search terms only UPPERCASE is
boolean; lowercase `and` is a plain search term," and asks us to check eval/where's case rules against Splunk's
docs before relying on that in the lexer.

Splunk's own documentation ("Boolean expressions with logical operators," Splunk Enterprise 9.4) says:

> "The Splunk search processing language (SPL) supports the following logical operators in Boolean expressions:
> AND, OR, NOT, and XOR."

> "The operators must be capitalized."

Neither sentence is scoped to the `search` command only. The same page's "Order of evaluation" section describes
a *precedence* difference, not a *case* difference, between contexts:

> "The search command evaluates OR before AND operators (XOR is not supported). The eval and where commands
> evaluate AND before OR operators."

`XOR` is only available in `eval`/`where`, not in a plain `search` term — that is a parser/semantics concern
(operator availability), not a lexing concern. No Splunk doc page found states a different case-sensitivity rule
for `eval`/`where` vs `search` — capitalization is required everywhere these are used as boolean operators.

## Decision

- The lexer is context-free about capitalization: it never tracks whether it is "inside" `search`, `eval` or
  `where` to decide whether `and`/`or`/`not`/`xor` is a boolean operator.
- Emit `BOOLEAN` only for the exact, word-boundary-matched, uppercase forms `AND`, `OR`, `NOT`, `XOR`.
- Emit `WORD` for every other casing (`and`, `or`, `not`, `And`, `aND`, …) in every command context, including
  inside `eval` and `where`.
- CLAUDE.md §5's existing phrasing needs no correction: it is accurate for `search` as written, and for
  `eval`/`where` a lowercase `and`/`or`/`not` is simply not a boolean operator there either (it would surface as
  a parse or semantic problem downstream — e.g. an undefined-field reference — not as a lexer decision). Operator
  *precedence* and `XOR` *availability* vary by command; capitalization does not, and only capitalization is the
  lexer's concern.

## Consequences

- One scan rule, no per-command state in the lexer — keeps it a flat, context-free, O(n) hand-written scanner.
- Highlighting and formatting both treat `search error and timeout` the same way: `and` renders as a plain word,
  never colored as a boolean operator, matching Splunk's actual runtime behavior.
- If a future Splunk release changes this, only this ADR and the lexer's `BOOLEAN` match list need revisiting —
  no parser or command-dictionary changes.
