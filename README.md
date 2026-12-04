# | makepretty

**Format and highlight Splunk® SPL searches, right in your browser.**

> "makepretty" is a codename; the final name is not decided yet.

A free syntax highlighter and formatter for Splunk SPL that runs entirely in your browser.
Paste a messy query, press **Format**, copy clean, coloured SPL. Nothing you type ever leaves the browser.

## Principles (in priority order)

1. **Never change a query's meaning.** Format safely or don't format at all.
2. **Nothing leaves the browser.** No query text in any network request, log, analytics or error report.
3. **Fast on a cheap phone, works offline.**
4. **Share links work forever.**
5. **Few dependencies, few settings, few moving parts.** Low maintenance beats feature count.
6. **Everything is checked automatically; every deploy can be rolled back.**

## Non-goals

- No backend, accounts, database, or server-side code of any kind.
- No running queries, no connecting to Splunk instances, no Splunk REST calls.
- No AI/LLM features or third-party API calls.
- No storing user content anywhere except, opt-in, your own browser.
- No third-party scripts, fonts, CDNs, trackers or ad networks.

## Development

Requires Node (version in [`.nvmrc`](.nvmrc)) and npm ≥ 12.

```sh
npm ci            # install (never `npm install <pkg>` without discussion first)
npm run verify    # everything CI runs, in order
```

- [CONTRIBUTING.md](CONTRIBUTING.md) — fixtures, commands, commit style
- [SECURITY.md](SECURITY.md) — reporting a vulnerability
- [docs/adr/](docs/adr/) — design decisions
- [docs/runbook.md](docs/runbook.md) — rollback and incident steps
- [docs/style-guide.md](docs/style-guide.md) — how SPL is formatted (placeholder, fills in through Phase 4)

## License

MIT. Third-party code is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

Not affiliated with or endorsed by Splunk LLC or Cisco.
Splunk is a trademark or registered trademark of Splunk LLC in the United States and other countries.
