# Expected-output fixtures

Run by `packages/core/src/fixtures.test.ts` (part of `npm run test`). For each pair it checks that:

- `format(NAME.spl)` equals `NAME.formatted.spl`;
- the result is flagged formatted (or, for `refuse-*`, not formatted);
- formatting the expected output again changes nothing;
- `minify(NAME.formatted.spl)` has the same tokens as the input.

## Files

| File | What |
|---|---|
| `NAME.spl` | The input, anonymised. |
| `NAME.formatted.spl` | The expected output, **written by hand** from `docs/style-guide.md`. Never generate it by running the formatter. |
| `NAME.options.json` | Optional. Non-default options, e.g. `{ "keywordCase": "upper" }`. Same keys as `FormatOptions`. |

- Each file ends with one newline (`\n`, or `\r\n` for CRLF inputs). The test strips it before comparing.
- `refuse-*` fixtures are queries the formatter must leave alone (unbalanced brackets, too deep). Their
  expected file is a byte-for-byte copy of the input, and the test compares them whole.
- Everything else must actually format (`formatted: true`), so a silent fallback can't pass.
- `.gitattributes` marks this folder `-text`: git never converts line endings here.
- NAME is short kebab-case naming what it tests. Every file must belong to a pair.

## Anonymising

Use neutral placeholders: indexes like `web`/`auth`, hosts `host-01`, IPs from `192.0.2.0/24` or
`10.0.0.0/8`, domains under `example.com`/`example.org`, users `user_a`. Queries here are written from
scratch; nothing is copied from Splunk documentation.
