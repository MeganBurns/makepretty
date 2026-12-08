# Contributing

Thanks for helping. The rules that matter most are in the [README principles](README.md#principles-in-priority-order):
above all, the formatter must never change what a query means.

## Setup

```sh
npm ci
npm run verify
```

Install with `npm ci` only. Please don't add a dependency (`npm install <pkg>`) without opening an issue first:
every new package is supply-chain risk, and new runtime dependencies need an ADR in [docs/adr/](docs/adr/).

## Add a test query (fixture)

1. **Anonymise it:** replace hostnames, IPs, usernames, index names and anything internal.
2. Add `tests/fixtures/NAME.spl` (input) and `tests/fixtures/NAME.formatted.spl` (expected output). Write the
   expected output **by hand** from [docs/style-guide.md](docs/style-guide.md); never by running the formatter.
3. Run `npx vitest run packages/core/src/fixtures.test.ts`.
4. Every formatter bug fix needs a fixture that reproduces it.

Options, refused queries and newline rules: [tests/fixtures/README.md](tests/fixtures/README.md).

## Add a command to the dictionary

Edit `packages/core/data/commands.yaml`. No code changes needed. Fields:
`name` (lowercase), `category` (generating | streaming | transforming | orchestrating | dataset), `args[]`, optional `deprecated` and `spl2`,
and a one-line `description` **in your own words**, 1-120 characters.

Then run `npm run generate`, which validates the YAML against `packages/core/data/commands.schema.json`
and compiles it to `packages/core/src/generated/commands-data.ts`. It fails with a clear message if:
the YAML doesn't parse, it doesn't match the schema, a name is duplicated or not lowercase, a category
isn't one of the five above, or a description is empty or over 120 characters.

**Commit the regenerated file along with your YAML change** — it's checked into git (so CI doesn't need
a build step before it can lint), not gitignored. `npm run test` fails with a clear message if the two
are out of sync, so don't skip the `npm run generate` step.

## What we can't accept

- Text copied from Splunk's documentation, help text, examples or `searchbnf.conf`.
- GPL-licensed code (it would force this project to GPL). MIT, BSD, Apache-2.0 and ISC code is fine, with attribution in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- `innerHTML` and similar HTML insertion. ESLint will fail the build.

## Commits and pull requests

- PR titles are [Conventional Commits](https://www.conventionalcommits.org/) (`feat(core):`, `fix(web):`, `docs:` …);
  PRs are squash-merged, so the title becomes the commit message.
- A change that alters formatted output for existing fixtures must bump `STYLE_VERSION` and use `feat(core)!:`.

Before opening a PR:

- [ ] `npm run verify` passes
- [ ] Formatter changes have fixtures
- [ ] No new HTML insertion points, no new runtime dependency (or an ADR)
- [ ] Size budget still met
