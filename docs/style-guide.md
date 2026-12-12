# Style guide

How makepretty lays out queries (style version 1). Style v1 was released with makepretty 1.0.0.
From here on, any change to existing formatted output (existing fixtures included) bumps
`STYLE_VERSION` and gets a CHANGELOG entry. The implementation is `packages/core/src/printer.ts`.
The safety rules it works within are in `docs/adr/0010-formatter-safety.md`.

## The one rule behind all the others

The formatter never changes a query's tokens, and it never reorders them. It only decides what goes
in each gap between two tokens: nothing, one space, or a line break plus indent. It may add or
remove a gap only at **structural boundaries**:

- either side of a `|`
- just after `[`
- just before `]`

Everywhere else, a gap stays a gap and touching tokens stay touching. So `host,uri_path` stays tight
and `if(a,"y","n")` is never spread out, because adding a space can change what Splunk reads.

Every result is checked against the input before it is returned (see "When the formatter won't
format").

## Options

| Option | Values | Default |
|---|---|---|
| `indent` | `2`, `4`, `'tab'` | `4` |
| `pipePosition` | `'lineStart'`, `'lineEnd'` | `'lineStart'` |
| `keywordCase` | `'preserve'`, `'upper'`, `'lower'` | `'preserve'` |
| `breakLongLists` | `true`, `false` | `true` |
| `printWidth` | a number, clamped to 20–1000 | `100` |

An unknown or invalid value falls back to its default.

## Pipes

- The first command starts at column 0. If it had a leading `|`, the pipe is kept, followed by one
  space. A pipe is never added.
- Every later command starts a new line.
  - `lineStart`: the line starts with `| name …` (one space after the pipe).
  - `lineEnd`: the previous line ends with ` |` and the next line starts with the command name, at the
    same indent.
- Line breaks you typed inside a command are collapsed to one space, except next to comments (see
  "Comments").

## Indentation

The top-level pipeline is at level 0. Each level is one `indent` unit (a tab counts as 4 columns when
measuring line width). Continuation lines of a command (broken lists, clause breaks, a kept line
break) are at the command's level + 1.

## Subsearches

- **Inline:** a subsearch with a single command stays on the current line, tight against its
  brackets (`[search index=b]`), if it fits within `printWidth`.
- **Block:** otherwise, the subsearch is printed as a bracket-led block.
  - `[ command` opens on a new line, one level deeper than the enclosing command.
  - Its later commands are one level deeper than the enclosing command, as `| …` (or end with ` |`
    under `lineEnd`), so they line up under the `[`, even when the `[` touches the previous token.
  - If its first command has a leading pipe, the block opens as `[ | cmd …`.
  - ` ]` closes the last line.
  - A subsearch always becomes a block if it has more than one command, contains a kept comment line
    break, or contains a block.
- If the `[` touched the previous token in the input (`x=[…]`), it stays touching and the block
  starts where the `[` is: `user=[ | inputlookup vips.csv`. Later commands are still one level deeper
  than the enclosing command, not at the `[`'s column.
- After a block, the rest of the command continues on a new line at the command's level + 1, if
  there was a gap after the `]`.

## Comments

- A newline next to a comment (```` ``` … ``` ````, or a macro that starts exactly with
  `` `comment( ``, case-sensitive) is kept as a line break. A comment that was on its own line stays on
  its own line, and a comment at the end of a line stays there. A comment that opens a command (before
  its first word) doesn't push that word to continuation indent.
- A comment on its own line before a pipe belongs to the next command and is printed at that
  command's level. Under `lineEnd` the pipe comes after such a comment (``` ```group them``` | ```),
  because tokens are never reordered.
- Known limitation: a `` `comment(…)` `` macro on its own line before a pipe stays with the *previous*
  command (it's a macro, not trivia, to the parser), so it's printed at that command's continuation
  indent rather than at the next command's level.

## Keyword case

`keywordCase: 'upper'` or `'lower'` re-cases only `by`, `as`, `over` and `where`, and only when the
word is:

- an argument (not the command name);
- not inside parentheses;
- not next to an operator (`by=1` is a field);
- not in `search`, `where`, `eval` or `fieldformat`, where it may be a search term or a field name.

`OUTPUT`/`OUTPUTNEW` (uppercase only, ADR 0005) and the booleans `AND OR NOT XOR` are never re-cased.

## Long argument lists (eval, case(), stats)

Applies when `breakLongLists` is on and a command's single-line form, plus its indent, is longer than
`printWidth`. Only these commands are broken:

- the eval family: `eval`, `fieldformat`;
- the stats family: `stats`, `eventstats`, `streamstats`, `tstats`, `chart`, `timechart`.

Rules:

- **Top-level commas:** a break after every comma that had a gap after it. Continuation lines are at
  the command's level + 1.
- **Clauses:** a break before `by`/`over` (and `from`/`where`), see "Long commands: clause breaks".
  Commas after the first clause don't break, so the clause stays on one line.
- **Calls:** a call that would still run past `printWidth` is broken after its commas that had a gap,
  one level deeper than the line it starts on (and at least two levels deeper than the command).
  `case()` breaks after every second comma, so each condition stays with its value.
- No gap, no break. A list written without spaces stays on one line, however long.

## Long commands: clause breaks

Applies when `breakLongLists` is on and a command's single-line form, plus its indent, is longer than
`printWidth`. Unlike long lists, it applies to every command except `search`, `where`, `eval` and
`fieldformat`, where these words may be search terms or field names.

- A break before each top-level `where`, `by` and `over` that had a gap before it, and in `tstats` also
  before `from`. Continuation lines are at the command's level + 1.
- Top-level only: never inside parentheses, a call or a subsearch.
- Not next to an operator: `by=1` and `from=x` are fields.
- No gap, no break: `count(x)where …` stays as it is.
- Each clause stays on one line. In the eval and stats families, commas before the first clause still
  break as a long list (see above); commas after it don't.
- A command that fits within `printWidth` is never broken, and nothing inside an inline subsearch is.

So `| where …` as a command never breaks, while a `where` clause inside `tstats` or `timechart` does.

## Strings, regexes, comments, macros and `$tokens$`

Always copied exactly as written, byte for byte. The only token text the formatter ever changes is
the case of `by`/`as`/`over`/`where` (see "Keyword case").

## Line width

`printWidth` decides only three things: whether a single-command subsearch fits inline, whether a
long list or call breaks, and whether a long command breaks before its clauses. Nothing else wraps,
so a line can still run past `printWidth` (a long search, a long `where` command, or a list with no
gaps).

## Minify

`minify()` puts the whole query on one line. Every whitespace run, newlines included, becomes one
space, and leading and trailing whitespace is removed. Touching tokens stay touching, and the result
is checked like `format()`'s.

## When the formatter won't format

The original text is returned unchanged, with a diagnostic, when:

- brackets or parentheses don't balance, or nesting is deeper than 50 ("Not formatted: …");
- the query has more than 100 problems, and one of the problems past the first 100 is the kind
  that blocks formatting, such as an unclosed bracket ("Not formatted: too many problems to format
  safely.");
- the safety check fails, or anything unexpected happens ("Couldn't format safely — please report
  this query."). This means there is a bug; please report it.

A missing command name (`a |`) doesn't block formatting.

Formatting twice gives the same result as formatting once.

## Examples

Default options unless noted.

**1. Simple pipeline**

```
index=web sourcetype=access_combined status>=500   |  stats count by host,uri_path|sort -count | head 10
```
```
index=web sourcetype=access_combined status>=500
| stats count by host,uri_path
| sort -count
| head 10
```

`host,uri_path` stays tight because it had no space in the input.

**2. Nested subsearches.** The first has several commands, so it becomes a block. The second fits,
so it stays inline.

```
index=auth action=failure [search index=threat_intel | where score>80 | fields src_ip] | stats count by user [| inputlookup vip_users.csv]
```
```
index=auth action=failure
    [ search index=threat_intel
    | where score>80
    | fields src_ip ]
| stats count by user [| inputlookup vip_users.csv]
```

**3. Long eval with case()**

```
| eval severity=case(status>=500, "critical", status>=400, "warning", status>=300, "notice", true(), "ok"), duration_s=round(duration_ms/1000, 2), is_slow=if(duration_s>5, "yes", "no")
```
```
| eval severity=case(status>=500, "critical",
        status>=400, "warning",
        status>=300, "notice",
        true(), "ok"),
    duration_s=round(duration_ms/1000, 2),
    is_slow=if(duration_s>5, "yes", "no")
```

**4. stats with by** (`keywordCase: 'upper'`)

```
index=main | stats count as events, dc(user) as unique_users, avg(response_time) as avg_rt, perc95(response_time) as p95_rt by host, sourcetype | rename host as server
```
```
index=main
| stats count AS events,
    dc(user) AS unique_users,
    avg(response_time) AS avg_rt,
    perc95(response_time) AS p95_rt
    BY host, sourcetype
| rename host AS server
```

**5. Long tstats.** Commas break first, then each clause starts its own line.

```
| tstats summariesonly=true count, dc(All_Traffic.dest_port) as port_count from datamodel=Network_Traffic.All_Traffic where All_Traffic.action=blocked by All_Traffic.src_ip, All_Traffic.dest_ip
```
```
| tstats summariesonly=true count,
    dc(All_Traffic.dest_port) as port_count
    from datamodel=Network_Traffic.All_Traffic
    where All_Traffic.action=blocked
    by All_Traffic.src_ip, All_Traffic.dest_ip
```

**6. Comments**, `lineStart` and `lineEnd`

````
```Failed logins per user, last 24h```
index=auth action=failure earliest=-24h@h ```only real users```
| where user!="-"
```group them```
| stats count by user | where count > 5
````

`lineStart`:

````
```Failed logins per user, last 24h```
index=auth action=failure earliest=-24h@h ```only real users```
| where user!="-"
```group them```
| stats count by user
| where count > 5
````

`lineEnd`:

````
```Failed logins per user, last 24h```
index=auth action=failure earliest=-24h@h ```only real users``` |
where user!="-"
```group them``` |
stats count by user |
where count > 5
````
