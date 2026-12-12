# Changelog

makepretty follows [semantic versioning](https://semver.org/). The formatting style has its own number
(`style vN` in the footer). It goes up whenever a release changes how an already-formatted search is
laid out, so teams that keep searches in Git know when to expect a diff.

## 1.0.0 — 2026-12-12

The first public release. Style v1, command dictionary 2026-12.

### What you can do

- **Format** a messy SPL search with one button (or Ctrl+Shift+F, ⌘⇧F on a Mac). The formatter starts each command
  on its own line, indents subsearches and, if you want, breaks long `eval`, `case()` and `stats` lists
  over several lines. **Minify** puts a search back on one line.
- **Highlighting** of commands, functions, strings, macros, comments, dashboard tokens and more, as you type.
- **Copy** as plain text, as coloured HTML (pastes into email, chat and documents with its colours), or as Markdown.
- **Share** a search as a link. An optional **redact** setting swaps IP addresses and long quoted text for placeholders
  first.
- **Hidden-character warnings.** Invisible characters, text-direction tricks, look-alike pipes and brackets,
  non-breaking spaces and smart quotes are marked and explained. A search can look harmless and still contain them.
- **Open a file** by dropping it on the editor. It is read as plain text only.
- **Settings** for indent, pipe position, keyword case and line width, plus light, dark or system theme.
  They're saved in your browser.
- **Keyboard first:** every action has a shortcut, and pressing `?` lists them. Shortcuts work on non-English keyboard layouts.
- **Examples** menu to try it out, and a style guide that explains every layout rule.
- **Offline single file:** `makepretty.html`, attached to this release. Download it once and open it from disk:
  it works with no network at all, which suits locked-down and air-gapped machines.

### Your search is safe with it

- **It never changes what a search means.** Formatting changes only spacing and line breaks (plus keyword case,
  if you ask for it). Every result is checked against your original before you see it. If the check fails, you
  get your original back with a message, never a guess.
- **Your search never leaves your browser.** There is no server, no account, no cookies, no analytics and no
  third-party code. The page makes no requests to any other site, and an automated test fails the build if that
  ever changes.
- **Only your settings are saved**, in your own browser. Your searches aren't saved anywhere.
- **Share links contain the whole search.** Anyone with the link can read it, and it stays in the browser history
  of whoever opens it. makepretty removes it from the address bar once it's loaded. Treat a link from someone
  else as untrusted: it is only ever loaded as plain text, and you're asked before it replaces a search you were
  editing.
- **A strict security policy** stops the page from running any code but its own, or sending data anywhere. The
  offline file has the same protection: it can only run the exact scripts it was built with.

### Checking a download

Each release has `makepretty.html`, `sbom.spdx.json` (the list of code it's built from) and `SHA256SUMS.txt`.
`makepretty.html` carries the licence notices of the open-source code it includes in a comment at the top. The site publishes the
same list as `THIRD_PARTY_NOTICES.txt`. The files are built by GitHub Actions from the release tag, and come with a signed record of how they were built
(build provenance). To check them, run `sha256sum --check SHA256SUMS.txt` in the download folder, and
`gh attestation verify` on each file: the exact commands are in `docs/runbook.md`, "Check what was published".
