# 0004. Boolean operators are case-sensitive; command keywords are not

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

### KEYWORD (`by`, `as`, `over`, …) is a separate, case-insensitive category

CLAUDE.md §5 also lists `by as over output outputnew …` as `KEYWORD` tokens — a different category from the
logical operators above. Splunk's "Understanding SPL syntax" page (Splunk Enterprise/Splunk Cloud Platform,
SPL Search Reference, version 10.2, updated 2026-01-09,
<https://help.splunk.com/en/splunk-enterprise/spl-search-reference/10.2/introduction/understanding-spl-syntax>)
draws exactly this line: it has one heading for command keywords, naming `AS`, `BY`, `OVER` and `WHERE` as
examples and saying they may be written in either case (uppercase is only a documentation convention), and a
separate heading for logical operators (`AND`, `OR`, `NOT`, `XOR`) saying those must always be uppercase when
they appear in a command's syntax. That page doesn't name `OUTPUT`/`OUTPUTNEW` specifically, so this decision
doesn't extend to them yet — they stay plain `WORD`, matching lexer.test.ts's existing "provisional, flagged for
1.2" note for the rest of the KEYWORD list.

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
- `KEYWORD` matching (`by`, `as`, `over`) is case-insensitive: emit `KEYWORD` for any casing of those three
  words, keeping the token's `value` as written (case is a classification detail, not a normalization). This is
  the opposite rule from `BOOLEAN` — the two categories are matched independently, by design.

## Consequences

- One scan rule, no per-command state in the lexer — keeps it a flat, context-free, O(n) hand-written scanner.
- Highlighting and formatting both treat `search error and timeout` the same way: `and` renders as a plain word,
  never colored as a boolean operator, matching Splunk's actual runtime behavior.
- If a future Splunk release changes this, only this ADR and the lexer's `BOOLEAN` match list need revisiting —
  no parser or command-dictionary changes.
- `stats sum(bytes) As total BY host` and `stats sum(bytes) AS total by host` highlight identically — only
  `AND`/`OR`/`NOT`/`XOR` are capitalization-sensitive; `BY`/`AS`/`OVER` are not.
