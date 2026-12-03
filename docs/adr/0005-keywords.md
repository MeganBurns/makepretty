# 0005. `where` joins KEYWORD; `OUTPUT`/`OUTPUTNEW` become a separate, uppercase-only KEYWORD

Status: Accepted · Date: 2026-12-03

## Context

CLAUDE.md §5 lists `by as over output outputnew …` as the KEYWORD set and asks us to check Splunk's
docs and record the decision before implementing it. ADR 0004 already did part of this research: it
found that Splunk's "Understanding SPL syntax" page (SPL Search Reference, version 10.2, updated
2026-01-09) names `AS`, `BY`, `OVER` and `WHERE` together as command keywords that may be written in
any case — but that page doesn't mention `OUTPUT`/`OUTPUTNEW`, so ADR 0004 deliberately stopped short
of deciding their case rule and left all of `output`/`outputnew`/`where`/`from`/`datamodel` as plain
`WORD` (`lexer.ts`'s `COMMAND_KEYWORDS` comment, `lexer.test.ts`'s doc comment).

Separately, Splunk's `lookup` command reference (SPL Search Reference, the `lookup` command page)
describes `OUTPUT`/`OUTPUTNEW` as the clause that names which lookup-table fields to add to the
results (parallel in role to `AS`, which renames one), and states that this clause must be written in
capitals — unlike `AS`/`BY`/`OVER`/`WHERE`, which the "Understanding SPL syntax" page says may be
written in either case. So `OUTPUT`/`OUTPUTNEW` need a different, stricter matching rule than the rest
of the KEYWORD list, not just a later addition to the same case-insensitive set.

`from` and `datamodel` are not addressed by this ADR — no source found during this research names
their case rule as a KEYWORD (as opposed to `tstats`'s own argument names), so they stay plain `WORD`
until a later step looks at them specifically.

## Decision

- `where` joins `COMMAND_KEYWORDS` (the existing case-insensitive set alongside `by`/`as`/`over`): any
  casing of `where` lexes as `KEYWORD`, keeping its original casing in the token's `value`.
- `OUTPUT`/`OUTPUTNEW` get their own matching rule, `UPPERCASE_ONLY_KEYWORDS`, checked by exact value —
  the same mechanism the lexer already uses for `BOOLEAN`'s `AND`/`OR`/`NOT`/`XOR`. Only the literal
  uppercase forms `OUTPUT` and `OUTPUTNEW` lex as `KEYWORD`; any other casing (`output`, `Output`,
  `outputNew`, …) lexes as plain `WORD`, the same as a lowercase `and` does today.
- `from` and `datamodel` are left out of this decision; they stay plain `WORD`.

## Consequences

- The lexer now has two independent, exact-vs-case-insensitive KEYWORD mechanisms living side by side
  (`COMMAND_KEYWORDS` and `UPPERCASE_ONLY_KEYWORDS`), in addition to `BOOLEAN`'s own exact-match set.
  All three stay flat, context-free Set lookups — no per-command parser state needed in the lexer.
- `lexer.test.ts`'s `tstats ... where ...` fixture changes `where`'s expected token type from `WORD` to
  `KEYWORD` (it keeps `from`/`datamodel` as `WORD`, unchanged); two new cases cover `OUTPUT`/`OUTPUTNEW`
  lexing as `KEYWORD` only when uppercase, and `output` used as an ordinary lowercase field name staying
  `WORD`.
- `| lookup mylookup id OUTPUT name AS username` now highlights `OUTPUT` and `AS` the same way, matching
  how Splunk itself requires `OUTPUT`/`OUTPUTNEW` to be written; `| lookup mylookup id output name` (a
  query Splunk would not parse as using the output clause at all) correctly does not highlight `output`
  as a keyword either — the lexer's classification tracks what Splunk actually treats as the clause, not
  just the spelling.
- A future step can revisit `from`/`datamodel` the same way, once a source for their case rule is found.
