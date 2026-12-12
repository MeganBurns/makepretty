# | makepretty

**Format and highlight Splunk® SPL searches, right in your browser.**

> makepretty is a working name; the final name may change before public launch.

### [Open makepretty →](https://meganburns.github.io/makepretty/)

Paste a messy search, press **Format**, copy it back clean. Free, with nothing to install and no account.

Before:

```
index=web sourcetype=access_combined status>=500   |  stats count by host,uri_path|sort -count | head 10
```

After:

```
index=web sourcetype=access_combined status>=500
| stats count by host,uri_path
| sort -count
| head 10
```

## What it does

- **Formats** pipes, subsearches and long `eval`, `case()` and `stats` lists, or **minifies** to one line
- **Highlights** SPL, and warns about hidden or look-alike characters
- **Copies** as plain text, coloured HTML or Markdown
- **Shares** a search as a link, with an option to redact IP addresses and long quoted text
- Light and dark themes, and settings for indent, pipe position, keyword case and line width

It never changes what a search means: every result is checked against the original, and if the check fails you
get the original back. It doesn't run searches or connect to Splunk.

## Use it offline

Each [release](../../releases) has `makepretty.html`: the whole formatter in one file. Download it, open it from disk,
and it works with no network at all. To check a download, run `sha256sum --check SHA256SUMS.txt` and
`gh attestation verify` ([exact commands](docs/runbook.md#3-check-what-was-published)). What changed: [CHANGELOG.md](CHANGELOG.md).

## Privacy

Your searches never leave your browser. There are no accounts, cookies or analytics. Only your settings are
saved, in your browser. A share link contains the whole search, so anyone with the link can read it, and it
stays in the browser history of whoever opens it. [More about privacy](https://meganburns.github.io/makepretty/privacy.html).

Found a problem? [Open an issue](../../issues/new). Issues are public, so please
leave out anything confidential. For security problems, see [SECURITY.md](SECURITY.md).

## Principles (in priority order)

1. **Never change a query's meaning.** Format safely or don't format at all.
2. **Nothing leaves the browser.** No query text in any network request, log, analytics or error report.
3. **Fast on a cheap phone, works offline** (download the single-file version from Releases; caching in the browser is planned).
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
- [docs/runbook.md](docs/runbook.md) — cutting a release, rollback and incident steps
- [docs/style-guide.md](docs/style-guide.md) — how SPL is formatted

## License

MIT. Third-party code is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

Not affiliated with or endorsed by Splunk LLC or Cisco.
Splunk is a trademark or registered trademark of Splunk LLC in the United States and other countries.
