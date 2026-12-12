# Pre-launch security review — 2026-12

_Date: 2026-12-12 · Branch: `review/pre-launch` (at 1d4b642) · Method: `/security-review`, run by a fresh read-only subagent against CLAUDE.md §6, §6a and §13; no build or tests; the only npm commands were `npm ls --omit=dev` and `npm audit --omit=dev`._

**No code was changed by the review.** Follow-ups are being done as separate PRs (see the end of this file).

## Findings

| # | Finding | Severity | Proven/Theoretical | Evidence | Suggested fix | file:line |
|---|---|---|---|---|---|---|
| 1 | Zero-width and bidi characters are flagged, but the flag is probably invisible. The mark wraps a 0px character, nothing gives it width, and `highlightSpecialChars()` isn't loaded. The share-link banner tells users to "hover over it". | medium | theoretical | The mark's CSS is background and border only. The repo's own e2e test says "a zero-width space renders 0px wide and can't be hovered reliably" (`e2e/functional/highlighting.spec.ts:84`) | Add `highlightSpecialChars()` or a visible pseudo-element, plus an e2e check that the mark is wider than 0px | packages/web/src/styles.css:531; packages/web/src/editor/index.ts:20; packages/web/src/editor/hiddenChars.ts:31 |
| 2 | A changed `#v1:` fragment silently replaces what the user typed. A page that opened makepretty, or frames it, could swap the search. | low | theoretical | `ui/link.ts:68`: the `hashchange` handler calls `replaceDocument` with no prompt | Ask before replacing text the user has edited | packages/web/src/ui/link.ts:68 |
| 3 | The scanner misses some non-breaking spaces and look-alikes: U+202F, U+2007, U+2060, U+200E/F, U+061C, U+00AD, U+2223, U+01C0 and U+2502. | low | proven | A node run of `findHiddenChars` returned 0 matches for each; U+FF5C and U+FF3B returned 1 | Add at least U+202F and U+2007, plus the others you choose | packages/core/src/hidden-chars.ts:18 |
| 4 | Formatter output is exempt from the 1 MB editor cap. | info | theoretical | `inputCap` lets `FORMAT_EVENT` through | Cap the formatted output, or record the exemption in an ADR | packages/web/src/editor/commands.ts:91 |
| 5 | `check-dist` doesn't assert that the CSP `<meta>` comes before the first resource (today it does in every page). | info | proven (no impact today) | All 5 pages printed `cspBeforeFirstResource: true` | Add an order assertion | packages/web/scripts/check-dist.ts:41 |
| 6 | CI tool installs aren't hash-locked: zizmor's PyPI dependencies, and `npm install -g npm@12.2.3`. | info | theoretical | ci.yml:46-49; setup-npm.sh:13-15 | Install with `--require-hashes` or a release binary plus checksum, or record the risk in an ADR | .github/workflows/ci.yml:49; scripts/setup-npm.sh:14 |
| 7 | The devcontainer's base image and its Node "lts" version float. | info | theoretical | `base:bookworm` with no digest | Pin by `@sha256:` and match Node to `.nvmrc` | .devcontainer/devcontainer.json:6 |
| 8 | The runtime tree is wider than the three direct deps: `@lezer/*`, `crelt`, `style-mod` and others. | info | proven | `npm ls --omit=dev --all` | Include them in the §6a diff review | package-lock.json |
| 9 | Redact covers only IPs and long double-quoted strings. The UI already says so. | info | proven (by design) | redact.ts header comment | None | packages/web/src/redact.ts:1 |

**No critical or high findings.** Nothing qualifies as "as an attacker I could…, demonstrated by…".

## Checked and clean
- **Share links:** the size cap applies before decompressing; proven with a 5 MB bomb refused in 1 ms, and the exact 100 KB boundary holds. The version map is safe from `__proto__`, own keys only, strict options. The link is removed from the address bar after reading.
- **Settings, local storage, `theme-init.js`:** allowlisted keys and values, `JSON.parse` in a try/catch.
- **Files and paste:** size checked first, read with `file.text()`, binary refused, `text/html` never read. Query params are never read.
- **DOM sinks:** none in source or in the built bundle; all text goes in with `textContent`.
- **Copy HTML:** escaping proven against an `onerror` payload; styles only from the fixed palette. **Markdown:** fence length is correct.
- **dist CSP:** proven byte-identical to §6 in all 5 pages; referrer meta present, no inline scripts or `on*=` attributes.
- **Workflows:** `permissions: {}`, every action SHA-pinned and the image digest-pinned, `persist-credentials: false`, no untrusted `${{ }}` in `run:`, no `pull_request_target`. Jobs with write permissions never run npm, and the deploy path has no cache.
- **Lockfile:** all `resolved` URLs point to registry.npmjs.org. `.npmrc` and Dependabot cooldowns are correct. `npm audit --omit=dev`: 0 vulnerabilities.

## Not checked
- **Needs a browser:** #1 and #2 in practice, and runtime Trusted Types behaviour.
- **dist may be stale:** it was built about 36 minutes before HEAD, with an empty base path. It wasn't rebuilt.
- **GitHub repo settings:** environment branch limit, ruleset, HTTPS, secret scanning, CodeQL.
- **Not built yet (Phase 4/5):** SVG/PNG export, context modes, service worker, `app-policy`.

## Suggested follow-ups (one concern per PR)
1. `fix(web)`: make hidden-character marks visible (`highlightSpecialChars` or a pseudo-element) and add an e2e check that each mark has a width above 0. Fixes #1.
2. `fix(core)`: widen `hidden-chars.ts` with the code points in #3, with unit tests.
3. `fix(web)`: confirm before a `hashchange` replaces edited text, with an e2e test. Fixes #2.
4. `test(web)`: add the CSP-order assertion to `check-dist`. Fixes #5.
5. `#4`, `#6`, `#7`: record a short ADR or pin the tool. Touching `ci.yml`, `setup-npm.sh` or the devcontainer needs your explicit OK (§6a).


**Status (2026-12-12):** approved and split into PRs A (#1, #3), B (#2), C (#4, #5, #8, on this branch) and D (#6, #7). #9 needs no change.
