# CLAUDE.md — makepretty (working name)

A free, browser-only syntax highlighter and formatter for Splunk SPL, hosted on GitHub Pages.
Users paste messy SPL → press Format → copy clean, coloured SPL. Nothing ever leaves the browser.

> Read this file fully before starting any task. When a rule here conflicts with a request,
> point out the conflict and ask before going ahead.

---

## 1. Principles (in priority order)

1. **Never change a query's meaning.** Format safely or don't format at all.
2. **Nothing leaves the browser.** No query text in any network request, log, analytics or error report.
3. **Fast on a cheap phone, works offline.**
4. **Share links work forever.**
5. **Few dependencies, few settings, few moving parts.** Low maintenance beats feature count.
6. **Everything is checked automatically; every deploy can be rolled back.**

## 2. Non-goals (do not build; push back if asked)

- No backend, accounts, database, or server-side code of any kind.
- No running queries, no connecting to Splunk instances, no Splunk REST calls.
- No AI/LLM features or third-party API calls.
- No storing user content anywhere except, opt-in, the user's own browser.
- No third-party scripts, fonts, CDNs, trackers or ad networks.

---

## 3. Legal and branding rules

- **Name:** the product is **makepretty** (working name; the final name may change before public launch), styled
  `| makepretty`; packages `@makepretty/*`. Tagline: "Format and highlight Splunk® SPL searches, right in your browser".
  Any new name must follow these rules too. The name must not start with or be confusingly similar to "Splunk". Page title pattern:
  "<Name> — <tagline>". No "splunk" in the domain, repo name, repo org, or package name.
- **No Splunk logos**, chevron, or look-alike marks. Themes may resemble Splunk's editor colours, but not its branding.
- **Footer disclaimer (required):** "Not affiliated with or endorsed by Splunk LLC or Cisco.
  Splunk is a trademark or registered trademark of Splunk LLC in the United States and other countries."
- **Never copy Splunk-owned files or docs.** Do NOT use `searchbnf.conf`, Splunk's help text, or Splunk's
  examples word for word. The command dictionary is written by us, from scratch.
- **Reusing other code:** MIT/BSD/Apache/ISC code only, with attribution in `THIRD_PARTY_NOTICES.md`.
  **Do not copy GPL code** (e.g. `kotlaluk/spl-parser` is GPL-3.0); it would force our license to GPL.
- Our license: **MIT** (decide before first public release; update here if changed).

---

## 4. Architecture

Static single-page app. TypeScript + Vite + CodeMirror 6. npm workspaces monorepo.

Entries marked *(planned, Phase N)* don't exist yet; everything else does. Update this tree in the same PR
that adds, moves or removes a path.

```
/
├─ packages/
│  ├─ core/                       # PURE TS. Zero runtime deps. No DOM, no browser APIs.
│  │  ├─ src/lexer.ts             # text → tokens. Never throws. Linear time.
│  │  ├─ src/hidden-chars.ts      # Trojan Source / look-alike character scan
│  │  ├─ src/commands.ts          # command-dictionary lookups over the generated data
│  │  ├─ src/generated/           # commands-data.ts, compiled by `npm run generate` (committed, never hand-edited)
│  │  ├─ src/parser.ts            # tokens → Pipeline tree. Error-tolerant, lossless, iterative (ADR 0008)
│  │  ├─ src/test-support/        # test-only shared code (tricky-input corpus, fast-check SPL arbitraries, perf harness); imported only by *.test.ts (lint-enforced); not built, not in coverage
│  │  ├─ src/printer.ts           # tree + options → formatted text (layout rules: docs/style-guide.md)
│  │  ├─ src/verify.ts            # token + gap equivalence safety check (ADR 0010)
│  │  ├─ src/format.ts            # format() and minify(): lex → parse → print → verify, original text on any failure
│  │  ├─ src/contexts/            # unwrap/wrap: plain, conf, xml, json, yaml (planned, Phase 5)
│  │  ├─ src/escape.ts            # THE ONLY HTML/XML escaping module (escapeHtml)
│  │  ├─ src/index.ts             # public API: tokenize(), parse(), format(), minify(), verify(), escapeHtml(), STYLE_VERSION
│  │  ├─ data/commands.yaml       # human-edited command dictionary (source)
│  │  ├─ data/commands.schema.json # JSON Schema the dictionary is validated against
│  │  └─ build/compile-commands.ts # commands.yaml → src/generated/commands-data.ts
│  └─ web/                        # the GitHub Pages site
│     ├─ src/main.ts              # entry: mounts the editor and wires the static shell's toolbar/dialogs
│     ├─ src/styles.css           # themes as CSS custom properties
│     ├─ src/editor/              # CodeMirror StreamLanguage + themes + hidden-char marks, built on core's lexer; palette.ts = fixed copy-as-HTML theme table
│     ├─ src/ui/                  # toolbar, menus, settings drawer, cheat sheet, status line, copy, file drops, share popover, opening share links (export: planned, Phase 5)
│     ├─ src/copy-formats.ts      # pure copy builders: toHtml() (escape.ts + palette table), toMarkdown()
│     ├─ src/test-support/        # test-only helpers (theme CSS parsing); not built, not in coverage
│     ├─ src/state.ts             # single state object (text + settings)
│     ├─ src/settings.ts          # settings validation (key allowlist) + local storage load/save
│     ├─ src/shortcuts.ts         # layout-aware shortcut matching (ADR 0011)
│     ├─ src/cursor.ts            # keeps the cursor on the same token across Format/Minify
│     ├─ src/examples.ts          # "Try an example" queries (our own)
│     ├─ src/limits.ts            # editor input cap (1 MB)
│     ├─ src/files.ts             # reads dropped/pasted files as text: size cap checked first, binary refused
│     ├─ src/share.ts             # versioned share-link encode/decode: size caps, version → decoder map (ADR 0012)
│     ├─ src/lz.ts                # lz-string's URI codec, ported, with a capped decoder (decompression-bomb guard, ADR 0012)
│     ├─ src/redact.ts            # "Redact before sharing": IPs and long literals → placeholders
│     ├─ src/trusted-types.ts     # the one Trusted Types policy (planned, Phase 4: playbook 4.4, audit SEC-1)
│     ├─ build/                   # Vite plugins (security policy, build info, security.txt, shared head/footer + robots.txt + sitemap.xml) + security.txt template; offline.ts = offline-file inlining, hash policy and checks; notices.ts = licence notices (THIRD_PARTY_NOTICES.txt, script banner) (ADR 0015)
│     ├─ scripts/check-dist.ts    # post-build sanity check of dist
│     ├─ scripts/build-offline.ts # inlines `vite build --mode offline` into dist-offline/makepretty.html, then checks it (ADR 0015)
│     ├─ vite.config.ts
│     ├─ public/                  # copied to dist as is: icons, social image, web manifest, assets/theme-init.js (ADR 0013)
│     ├─ art/                     # SVG sources for the icons and social image (rendered by scripts/render-images.mjs)
│     ├─ index.html               # the app
│     ├─ about.html, privacy.html, style-guide.html # static pages, no JavaScript needed (ADR 0013)
│     └─ 404.html
├─ tests/                         # repo-level Vitest tests: lint bans, core import bans, security.txt, Playwright image pin, dev container pins, build outputs ignored by git/Prettier/ESLint
├─ tests/fixtures/                # NAME.spl + hand-written NAME.formatted.spl (+ optional NAME.options.json); run by core/src/fixtures.test.ts; see its README
├─ e2e/                           # Playwright: functional/, smoke/, a11y, pages, shell, no-outbound, trusted-types, offline (file://) specs + egress fixture
├─ e2e/xss/                       # XSS and privacy suite: payloads × input routes × outputs, plus detector self-tests
├─ scripts/                       # lighthouse.mjs (`npm run lhci`), render-images.mjs (icons, by hand), setup-npm.sh (CI npm install)
├─ docs/adr/                      # design decision records (one short file per decision)
├─ docs/reviews/                  # dated audits and reviews
├─ docs/runbook.md                # cutting a release, rollback, service worker kill switch, incident steps
├─ docs/later/                    # parked CI workflows/jobs + when to restore each
├─ CHANGELOG.md                   # hand-written, one section per release (runbook "Cutting a release")
└─ .github/workflows/             # ci, deploy, release
```

### Hard architectural rules

- `core` must never import from `web`, the DOM, or any browser global. Keeping it dependency-free means it can later be reused as an npm package, a CLI, a browser extension or a VS Code extension.
- **One lexer for everything.** Highlighting (CodeMirror `StreamLanguage`) and formatting both use
  `core`'s lexer. Do not write a separate Lezer grammar or regex highlighter.
- The app is a single page. Any state lives in the `#` part of the URL. No routes, no 404-redirect hacks.
  About, Privacy and Style guide are separate static HTML files that work without JavaScript (ADR 0013).
- Allowed runtime deps: `@codemirror/*`, `lz-string`. Adding any other runtime dependency requires a written justification in the PR and an ADR.
  (The share-link format is lz-string's, but `web/src/lz.ts` implements it so decoding can be capped; the package is a test-only devDependency. ADR 0012.)
- No UI framework unless the settings UI becomes complex. If so, Preact only, via an ADR.
- No CSS framework. Plain CSS with custom properties (`--bg`, `--fg`, `--tok-command`, …).
- System font stack only: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`.

---

## 5. The engine (core)

### Lexer
Hand-written character scanner. **No regex with nested repetition** (it could hang on crafted input, i.e. ReDoS). It must never throw, and must run in O(n).
Each token carries `{ type, value, start, end }`. Token types:
`PIPE, LBRACKET, RBRACKET, LPAREN, RPAREN, COMMA, STRING, QUOTED_FIELD ('field name' — single quotes are field references in eval/where),
MACRO, COMMENT, TOKEN_PLACEHOLDER ($tok$, $form.x$, $time.earliest$),
TIME_MODIFIER (earliest=-24h@h), OPERATOR (= != < <= > >= == . + - * / %), BOOLEAN (AND OR NOT XOR — in search terms only UPPERCASE is boolean;
lowercase `and` is a plain search term. Check eval/where case rules against Splunk docs and record the result in an ADR),
KEYWORD (by as over output outputnew …), NUMBER, WORD, WHITESPACE, NEWLINE, UNKNOWN`.

SPL details that must be handled:
- `|` and `[` inside quotes are not structural (same rule Splunk's own formatter uses).
- Escaped quotes inside strings (`\"`), and an unclosed string runs to end of input.
- Macros in backticks, including `` `comment("...")` `` and triple-backtick inline comments.
- Dashboard tokens `$...$` are their own token type: never split them, never treat them as errors.
- Regex in `rex`/`regex` arguments: copy exactly as written, never reformat.

### Parser
```
Pipeline = Command[]
Command  = { name, isFirst, args: Node[] }      (+ leading/pipe/beforeName/nameToken trivia slots, for losslessness)
Node     = Token | Subsearch(Pipeline) | FuncCall(name, args: Node[][]) | Group(children: Node[])
```
Lossless: flattening the tree reproduces the token list exactly. Tree details and trade-offs: `docs/adr/0008-parser-tree.md`.
Error-tolerant: unknown commands pass through unchanged; unbalanced brackets produce a diagnostic, not a crash.
**Nesting depth limit 50**: implement iteratively, or check depth explicitly (no unbounded recursion).

### Printer options (keep to ~5)
`indent` (2 | 4 | tab), `pipePosition` (lineStart | lineEnd), `keywordCase` (preserve | upper | lower),
`breakLongLists` (past `printWidth`: eval/case()/stats args one per line, and a break before each top-level
`where`/`by`/`over`, plus `from` in `tstats`), `printWidth` (default 100).
Plus `minify()` to collapse to a single line.
**Strings, regexes, comments and macros are copied exactly as written, always.**

### Safety invariants (enforced in code AND tests)
1. **Meaning preserved:** `tokens(format(x))` minus whitespace/newlines `===` `tokens(x)` minus whitespace/newlines
   (allowing only keyword-case changes when `keywordCase != preserve`).
2. **Formatting twice changes nothing:** `format(format(x)) === format(x)`.
3. **Minify round trip:** `tokens(minify(format(x)))` equals `tokens(x)` (ignoring whitespace).
4. **Never throws** on any input.

`format()` runs `verify()` before returning. If verification fails, **return the original text unchanged plus
a diagnostic** ("couldn't format safely — please report this query"). The UI shows the original. Never show unverified output.

### Formatting style is versioned
`STYLE_VERSION` is separate from the app version. **Style v1 is released** (with 1.0.0; ADR 0010, amendment of
2026-12-12). From now on, any change to existing output (including existing fixtures) must bump `STYLE_VERSION`
and get a CHANGELOG entry. Avoid churn: teams keep SPL in Git and diff it.

### Command dictionary
`packages/core/data/commands.yaml` → validated against a JSON Schema in CI → compiled to compact JSON at build time.
Fields: `name`, `category` (generating | streaming | transforming | orchestrating | dataset), `args[]`, `deprecated?`,
`spl2?`, `description` (our own words, one line). Contributors must be able to add a command without touching code.

### Context modes (unwrap → format → re-wrap)
`plain`, `conf` (savedsearches.conf with `\` line continuations), `xml` (classic dashboard: `&lt; &gt; &amp;`, `<![CDATA[`,
split any `]]>`), `json` (Dashboard Studio: use `JSON.stringify`), `yaml` (detection files). Each mode needs fixture tests.

---

## 6. Security rules (non-negotiable)

### Treat all input as plain text
| Input route | Rule |
|---|---|
| Editor typing/paste | CodeMirror default paste only (plain text). **Never** read the clipboard's `text/html`. |
| Drag-drop / open file | Read as plain text with `file.text()`, ignore the file type it claims, cap the size, never display the file itself. |
| Share link `#v1:...` | **Assume an attacker wrote it.** Decompress, cap the size (≤100 KB decompressed), check the version, load as editor text only. |
| Settings import / local storage | `JSON.parse`, then copy **only known keys**, check every value (colours must match `^#[0-9a-fA-F]{6}$`), ignore `__proto__`/`constructor`, fall back to defaults if anything is invalid. |
| URL query params | Don't read them. |

### Places text is output
- Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`,
  or string-form `setTimeout`/`setInterval`. ESLint fails the build on these.
- Render user text with `textContent` or CodeMirror. Error messages and snippets go through `textContent`.
- **Copy as HTML:** build it with DOM methods (`createElement` + `textContent`) then serialise, OR escape with `core/src/escape.ts`.
  Use **inline styles** (Outlook strips classes), with values taken only from our fixed theme tables.
- **Copy as Markdown:** fence = one backtick longer than the longest backtick run in the query (SPL uses backticks).
- **SVG export:** add text with text nodes only; download as a file with the correct file type; never open it on our own domain. PNG: canvas `fillText`.
- Never put user input into `document.title`, `href`, `src`, `location` or CSS.

### Hidden-character tricks ("Trojan Source")
Highlight and warn (never silently change): text-direction override characters U+202A–202E and U+2066–2069, invisible direction marks U+200E, U+200F, U+061C,
zero-width characters U+200B–200D, U+2060 and U+FEFF, the soft hyphen U+00AD,
look-alike pipes and brackets (U+FF5C `｜`, U+2223 `∣`, U+01C0 `ǀ`, U+2502 `│`, `［`, `］`), non-breaking spaces (U+00A0, U+202F, U+2007), smart quotes `“ ” ‘ ’`.
Every mark is visible (invisible characters get a box) and its label is reachable by hover and by keyboard (cursor next to it). Offer a "fix" button. Show a banner when such characters arrive via a share link.

### Limits
Editor input ≤ 1 MB; share links ≤ 100 KB decompressed; nesting depth ≤ 50. Show clear messages when a limit is hit.

### Security policy (production build only; injected as a `<meta>` tag at build time)
```
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none';
form-action 'none'; require-trusted-types-for 'script'; trusted-types app-policy
```
Plus `<meta name="referrer" content="no-referrer">`.
- `style-src 'unsafe-inline'` is a deliberate trade-off: CodeMirror adds its styles at runtime.
- A policy in a `<meta>` tag can't block other sites embedding ours in a frame (`frame-ancestors`), can't receive violation reports, and can't set HSTS. Accepted: no state-changing actions, no logins. Enforce HTTPS in the Pages settings.
- **Trusted Types:** one policy only, `app-policy`, in `web/src/trusted-types.ts` (lands with the service worker, playbook 4.4 / audit SEC-1; until then the CSP
  requires Trusted Types but no policy is registered, so every HTML/script sink throws). Enforcement is proven by
  `e2e/trusted-types.spec.ts`; the allowed names are pinned to this section by `check-dist` and `html-plugins.test.ts`.
  `createHTML` → throw. `createScript` → throw. `createScriptURL` → allow ONLY the exact service worker URL
  (base-path aware); throw for everything else. Service worker registration needs this.
  CodeMirror is verified violation-free (`e2e/trusted-types.spec.ts`); verify vite-plugin-pwa in 4.4. If it doesn't, record the fix in an ADR. Never loosen the policy without an ADR.
- No inline scripts or `on*=` attributes anywhere (Vite production builds already avoid them).

### Privacy
- The page makes no outbound requests at all. A Playwright test fails if any request goes to another origin.
- Settings are saved to local storage. **Query history and autosave are off by default** (opt-in, with a "clear" button).
- The Share button warns that the link contains the full query. An optional "redact" toggle swaps IPs and long literals for placeholders.
- Clipboard: write-only. Never request clipboard-read permission.
- Analytics: none by default. If ever added, it must be cookie-free, count page views only, and be documented in the privacy page and the security policy.

## 6a. Dependency and supply-chain rules (non-negotiable)

The realistic threat is a compromised npm package (e.g. the Shai-Hulud worm family) running code on the dev
machine or CI runner, stealing GitHub tokens, or tampering with the shipped site. Rules:

**Agent rules (Claude Code):**
- **Never run `npm install <pkg>`, `npm i <pkg>`, `npx <tool>`, `pnpm dlx`, `curl | sh` or similar for a new package/tool without
  asking first.** Say: package name, exact version, weekly downloads, publish date, maintainers, whether it has install
  scripts, and why existing deps can't do the job. Use `npm ci` for normal installs.
- Never use `npx <tool>` for something that isn't already a pinned devDependency (npx fetches the latest version).
- Never edit `.npmrc`, `package.json` `allowScripts`, `.github/workflows/*`, `.claude/**` or `.vscode/**` without being asked.
  Mention any change to these files at the top of your summary, because worms plant files in `.claude/` and `.vscode/`.
- Never print, read or move credentials (`~/.npmrc` tokens, `~/.config/gh`, SSH keys, cloud credentials, `.env`).

**Configuration:**
- npm ≥ 12 required (`engines.npm`, `packageManager`, `engine-strict=true`). `packageManager` carries the npm tarball's sha512
  (`npm@X.Y.Z+sha512.<hex>`); `scripts/setup-npm.sh` checks it before installing (runbook "Bumping npm"). npm 12 blocks dependency install scripts
  unless allowlisted. The allowlist (`npm approve-scripts`) lives in `package.json`. Keep it empty if possible, and every
  entry needs a one-line reason in an ADR.
- `.npmrc`: `min-release-age=7` (no version younger than 7 days), `save-exact=true`, explicit registry.
  Dependabot `cooldown: 7` days to match. For an urgent security fix: `npm install <pkg>@<ver> --min-release-age=0`, then review the lockfile diff by hand.
- `package-lock.json` is committed and treated as code. Every resolved URL must be `https://registry.npmjs.org/`
  (no git, tarball or HTTP sources). Enforce with `lockfile-lint` in `npm run lint`.
- CI runs `npm audit signatures` after `npm ci`. Signatures and provenance are useful signals but not proof:
  attackers have published malicious packages with valid provenance using stolen CI tokens.
- Dev tooling is the biggest attack surface (hundreds of transitive packages). Prefer fewer, widely used tools.
  Track `npm ls --all --omit=optional | wc -l` in the PR description when dependencies change.
- Runtime deps (`@codemirror/*`, `lz-string`) are pinned exactly. Before merging any update, review the actual code change with
  `npm diff --diff=<pkg>@<old> --diff=<pkg>@<new>`. **This includes transitive runtime deps**: they ship in the bundle too.
  List them with `npm ls --omit=dev --all` (today: `@lezer/common`, `@lezer/highlight`, `@lezer/lr`, `@marijn/find-cluster-break`,
  `crelt`, `style-mod`, `w3c-keyname`), and diff every one whose version changes in `package-lock.json`.

**CI rules:**
- Dependency code (`npm ci`, `npm run …`) only runs in jobs with no write-level permissions (`contents: write`,
  `pages: write`, `id-token: write`, `attestations: write`); read scopes such as `contents: read` and `pages: read` are fine.
  Jobs holding `contents: write`, `pages: write`, `id-token: write` or `attestations: write` must not check out or run npm:
  they only download artifacts and deploy, attest or upload (see `deploy.yml` and `release.yml`).
- No `cache:` in deploy or release jobs. (npm verifies cached tarballs against the lockfile hashes, so this is defence in depth.)
- harden-runner starts in `egress-policy: audit`. After ~2 weeks of logs, switch to `block` with `allowed-endpoints`
  (npm registry, GitHub, Playwright browser downloads, Lighthouse), recorded in an ADR.
- Tools run in CI (zizmor, actionlint, pinact) are pinned to exact versions, and checked by hash (zizmor: release binary +
  SHA-256; actionlint: image digest). The dev container's base image is pinned by digest and its Node version equals `.nvmrc`.

**Shipped code:** the security policy's `connect-src 'self'` stops a compromised runtime dependency from sending
queries anywhere with fetch, XHR, WebSocket or beacon. Top-level navigation is **not** blocked by the policy (a theoretical
exfiltration path), which is one more reason runtime dependency updates get a code-diff review.

**If a dependency you use is reported compromised:** follow `docs/runbook.md` "Compromised dependency": check whether
the bad version is in the lockfile or CI logs; if it ever ran, treat the machine/runner as compromised: revoke GitHub sessions and
tokens, rotate SSH keys, check the account for unknown repos, workflows, deploy keys and OAuth apps, check `.claude/`
and `.vscode/` across your repos, then rebuild from a clean environment.

### Language for security findings (for any security review done in this repo)
Never call something critical, high, or confirmed unless you can say "as an attacker I could [specific action],
demonstrated by [specific evidence]". Explicitly label each finding **proven** (evidence in hand) or **theoretical**
(plausible but not demonstrated). A missing control alone is informational until real impact is shown.

---

## 7. Performance budget (CI fails if exceeded)

CI enforces `size-limit` (in `check`) and Lighthouse (the `lighthouse` job). Both also run in `npm run verify`.

- First-load JavaScript ≤ **200 KB compressed** (`size-limit`).
- Lighthouse (mobile): Performance ≥ 95, Accessibility = 100, Best Practices ≥ 95, SEO ≥ 95.
- No layout jumping while loading (CLS ≈ 0). Draw a static HTML/CSS shell (toolbar + editor-sized box) first, then mount CodeMirror into the reserved space.
- **Load on demand** (when the feature is first used): image export, diff view, context modes, help panel data.
- Format on demand (button or shortcut), not on every keystroke. Debounce highlighting if needed.

## 8. GitHub Pages constraints

- Files are cached for 10 minutes and we can't change that → rely on Vite's content-hashed file names + the service worker cache.
- No custom headers → the security policy goes in a `<meta>` tag (see above).
- No server redirects → single page only.
- **Base path:** `vite.config.ts` uses `base: (process.env.BASE_PATH ?? '') + '/'`. Deploy sets `BASE_PATH` from
  `actions/configure-pages` (`/repo-name` on github.io, empty with a custom domain). Playwright's `baseURL` must respect it.
- **Custom domain:** `packages/web/public/CNAME` (not created yet: only when a custom domain is chosen); verify the domain in GitHub account settings; tick "Enforce HTTPS".
  If the site is ever removed, delete the DNS records first (otherwise someone could take over the domain).
- **Service worker** (vite-plugin-pwa, `registerType: 'prompt'`): pre-caches the hashed files only, scoped to the base path,
  shows a "new version available — reload" prompt. Keep a tested **kill-switch worker** at `packages/web/public/sw-kill.js`, documented in the runbook
  (both the service worker and the kill switch arrive in Phase 4; neither exists yet).
- **Offline single-file build:** `npm run build:offline` (no plugin: `vite build --mode offline` + `web/scripts/build-offline.ts`) →
  `packages/web/dist-offline/makepretty.html`, attached to every GitHub Release for air-gapped and locked-down environments.
  Everything is inlined; it works from `file://` with no network. Its own security policy: `script-src` = the SHA-256 hashes of the
  inlined scripts only, `connect-src 'none'`, `style-src 'unsafe-inline'` (CodeMirror's runtime styles), Trusted Types and referrer as
  above. Links to the other pages go to the live site. Checked on every build and by `e2e/offline.spec.ts` (ADR 0015).

## 9. State and share links

- One state object (`text`, `settings`). The UI only reads from it, and settings save to local storage only from it.
- Share link format: `#v1:<lz-string compressToEncodedURIComponent(JSON{t:text,o:options?})>` (implemented in `web/src/lz.ts`, output identical to lz-string 1.5.0; ADR 0012).
  **Never break an old version.** New formats get `v2:` etc., and `decode()` keeps an upgrade path for every past version.
  Share-link decoding has its own fixture tests, including old-version links.
- Once read, a share link is removed from the address bar (`history.replaceState`), so the query doesn't linger in it.
  Reloading therefore doesn't reopen the shared search (ADR 0012).

---

## 10. UX rules

- One main action: paste → **Format** → **Copy**. Put Copy right next to Format. Keep the cursor position after formatting.
- First load shows a messy example query plus a "Try an example" menu (3–5 examples of increasing complexity).
- Toolbar: Format (Ctrl/Cmd+Shift+F, same as Splunk), Minify, Copy text, Copy HTML, Copy Markdown, Share.
  Everything else (export, diff, context mode, settings) goes in an overflow menu or drawer.
- Shortcut cheat sheet on `?`. Test shortcuts on non-English keyboard layouts (Splunk's own Ctrl+\\ breaks on some). Let users rebind them.
- Clear empty, error and oversize states. Show where unmatched quotes or brackets are.
- "Copied ✓ (HTML)" toast that names the format copied.
- Respect the system light/dark and reduced-motion settings, with a manual override. Themes: Splunk-like light/dark, high contrast, colourblind-safe.
- Responsive: single editor with a sticky toolbar on narrow screens; optional side-by-side view on wide screens. Test at 320 px.
- Accessibility: WCAG 2.2 AA. Full keyboard use, visible focus, labelled editor. Document CodeMirror's Esc-then-Tab to leave the editor.
  Never use colour as the only signal.
- Footer: version stamp `vX.Y.Z · style vN · dictionary YYYY-MM`, links to About, Privacy, Changelog, Style guide, Report a problem, Security.
- Error boundary: "Something went wrong — Copy diagnostics / Report on GitHub". Diagnostics include version, browser and the error message, and **never the query** unless the user ticks a box.
- SEO: title and description aimed at searches like "SPL formatter", "Splunk query beautifier", "format Splunk search online"; static guide and FAQ content below the tool; Open Graph image; favicon; manifest icons; custom `404.html`.

---

## 11. Testing

| Layer | Tool | Notes |
|---|---|---|
| Unit + expected-output tests | Vitest | `tests/fixtures/*.spl` ↔ `*.formatted.spl`. Aim for 100+ real queries (Splunk Security Content, anonymised forum posts). |
| Random-input tests | fast-check | The invariants in §5. Run count from `FUZZ_RUNS` env (CI default 1000; weekly 20000 once `scheduled.yml` is restored). |
| Escaping | Vitest + fast-check | `escape.ts` round-trips; format → copy-HTML → parse back shows the payload as text only. |
| Browser tests | Playwright (Chromium, Firefox, WebKit) | Against the **production build** via `vite preview`, never the dev server. `ci.yml` runs all three; `deploy.yml` runs Chromium. |
| XSS payloads | Playwright `e2e/xss/` | Every input route × every output. Assert: no dialog, no new `<script>` or `on*` attributes (MutationObserver), no `securitypolicyviolation` event, editor text equals the input. |
| No outbound requests | Playwright | Fails on any request to another origin. |
| Accessibility | @axe-core/playwright | Zero violations. |
| Visual | Playwright screenshots | Main screen, light and dark. |
| Budgets | size-limit, Lighthouse | Lighthouse runs on `packages/web/dist` (`npm run lhci`). |
| Live smoke test | Playwright `e2e/smoke/` | Runs against `SMOKE_URL`: loads, formats a sample, security policy `<meta>` present, service worker registers, no outbound requests. Retry for up to 2 min to allow for CDN delay. |

Flaky tests: 1 retry in CI only; traces saved on failure. A test that only passes on retry is a bug to fix, not noise.

## 12. npm scripts (CI depends on these exact names)

Every script in the root `package.json`, in its order.

| Script | Does |
|---|---|
| `lint` | `lint:lockfile`, then ESLint (incl. `eslint-plugin-no-unsanitized`, bans on eval/Function/string timers/document.write), then Prettier check |
| `lint:lockfile` | `lockfile-lint` on `package-lock.json`: npm registry hosts only, HTTPS, integrity hashes, valid package names (§6a) |
| `generate` | Validates `packages/core/data/commands.yaml` against `commands.schema.json` and compiles it to `packages/core/src/generated/commands-data.ts`. Run by hand after editing the YAML; `test` fails if the committed output is stale |
| `typecheck` | `tsc -b` across workspaces |
| `test` | Vitest with v8 coverage of core (thresholds in `vitest.config.ts`): unit, build-plugin and repo-level tests, random-input tests with `FUZZ_RUNS` (default 100 locally, 1000 in CI). Excludes `*.perf.test.ts`. Includes the `tests/fixtures/` expected-output pairs (`packages/core/src/fixtures.test.ts`) |
| `test:perf` | Vitest on `packages/core/src/lexer.perf.test.ts`, `parser.perf.test.ts` and `format.perf.test.ts` (linear-time checks), outside coverage instrumentation, one file at a time (`--no-file-parallelism`) |
| `build` | `tsc -b`, then `vite build` of web + `packages/web/scripts/check-dist.ts` → `packages/web/dist` (respects `BASE_PATH`, injects the security policy) |
| `ci:check` | `test` → `build` → `build:offline` → `size`. Shared by ci.yml's `check`, deploy.yml's `build` and release.yml's `build` jobs so they can't drift |
| `build:offline` | `tsc -b`, then `vite build --mode offline` + `packages/web/scripts/build-offline.ts` → `packages/web/dist-offline/makepretty.html` (one file, everything inlined, hash-based security policy, checked; §8, ADR 0015) |
| `size` | size-limit (`.size-limit.json`) against `packages/web/dist/assets/*.js` |
| `test:e2e` | Playwright against `vite preview` of the existing `dist`, plus `e2e/offline.spec.ts` on the existing `dist-offline` file over `file://` (fails fast if `dist` is missing; accepts `--project=<browser>`) |
| `test:smoke` | Playwright smoke suite (`playwright.smoke.config.ts`) against `SMOKE_URL` |
| `lhci` | `scripts/lighthouse.mjs`: Lighthouse (mobile, median of 3 runs) on every page of the existing `dist` except 404, failing below the §7 scores. Reports in `.lighthouseci/`. Uses the `lighthouse` package, not `@lhci/cli` (ADR 0014) |
| `verify` | `lint` → `typecheck` → `test:perf` → `ci:check` → `test:e2e -- --project=chromium` → `lhci`. Mirrors CI's `check`, `e2e` (Chromium only) and `lighthouse` jobs; `workflow-lint` (actionlint, zizmor) and `dependency-review` run in CI only |

`packages/web` also has its own `dev` (Vite dev server), `build` (called by the root `build`), `build:offline` (called by the root `build:offline`) and `preview`
(used by Playwright's `webServer`).

Node version pinned in `.nvmrc` (current LTS) and `engines`; npm ≥ 12 pinned via `packageManager` and `engines.npm`.
Install with `npm ci` only. Commit `package-lock.json`. Supply-chain rules: §6a.

---

## 13. CI/CD (see `.github/workflows/`)

- `ci.yml` — PRs and main: `workflow-lint` (actionlint + zizmor), `check` (lint/types/tests/build/size),
  `e2e (chromium)`, `e2e (firefox)`, `e2e (webkit)` (Playwright), `lighthouse` (§7 scores), `dependency-review` (PRs only: blocks vulnerable or
  wrongly licensed deps). Also callable (`workflow_call`) with `fuzz-runs`.
- `ci.yml`'s `check` uploads `web-dist` and `web-dist-offline`; each `e2e` job downloads both.
- `deploy.yml` — push to main: **build once** (plain runner) → upload Pages + `web-dist` + `web-dist-offline` artifacts → `e2e` job tests that build → deploy → live smoke test → open an issue on failure.
  `concurrency: pages` (no cancelling). `github-pages` environment limited to `main`.
- Playwright jobs (ci `e2e`, deploy `e2e` and `smoke`; never the deploy `build` job) run in the digest-pinned Playwright container image, whose tag
  must match `@playwright/test` (ADR 0009; enforced by `tests/playwright-image.test.mjs`; bump steps in `docs/runbook.md`).
  Every job sets `timeout-minutes`.
- **CodeQL:** GitHub's default setup (JS/TS + Actions), no workflow file.
- `release.yml` — on `release: published` (cut by hand: runbook "Cutting a release"; not release-please, ADR 0015): unprivileged
  `build` (checks out the tag, checks it equals `v` + package.json version, `ci:check`, offline file + `npm sbom` SPDX + `SHA256SUMS.txt`
  → artifact) → privileged `publish` (no checkout, no npm: build-provenance attestation, `gh release upload`).
- **Parked until needed** (`docs/later/`, with a README saying when to restore each): `scheduled.yml` (weekly heavy fuzz, live smoke,
  `npm audit`), and the `pr-title` job. Restoring one means re-pinning its actions to SHAs,
  adding its check to the branch ruleset and updating this section.

### Pipeline rules
- Every workflow starts with `permissions: {}`; each job grants only what it needs.
- **Pin every action to a full commit SHA** with a `# vX.Y.Z` comment, and Docker images by `@sha256:` digest. Dependabot keeps
  the pins in `.github/workflows/` up to date. Pins in `docs/later/` are refreshed with pinact when a file is restored.
- `actions/checkout` always uses `persist-credentials: false`.
- Never put `${{ github.event.* }}` or other untrusted values directly in `run:` — pass them through `env:`.
- Never use `pull_request_target`. Fork PRs run read-only.
- No repository secrets. Pages deploys authenticate with OIDC.
- Releases attach their files after publishing, so GitHub's "immutable releases" setting must stay off (ADR 0015).

### Repo settings (manual, one-time)
- Branch ruleset on `main`: require PR, require checks `check`, `e2e (chromium)`, `e2e (firefox)`, `e2e (webkit)`, `lighthouse`, `workflow-lint`, `dependency-review` (add each parked job's check
  when it is restored); block force-push; squash-merge only (the PR title becomes the commit message, so write it as a Conventional Commit).
- Tag ruleset on `v*`: only admins may create, update or delete release tags; block force-push (runbook "Cutting a release").
- Pages → Source: **GitHub Actions**. Environment `github-pages`: deployment branches = `main` only.
- Turn on Dependabot alerts, secret scanning + push protection, private vulnerability reporting.
- Code security → CodeQL analysis → **Default setup**, languages JavaScript/TypeScript + GitHub Actions.
- Repo variable `SITE_URL` = the live site URL (used by `scheduled.yml` once restored).
- 2FA (passkey/security key) on the GitHub account and the domain registrar.

### Rollback
1. Revert the bad commit → automatic redeploy (preferred).
2. Or re-run the `deploy` job of the last good commit from the Actions tab (build artifacts are kept 30 days).
3. If a broken service worker is stuck on users' browsers: deploy the kill-switch worker (see `docs/runbook.md`).

---

## 14. Conventions

- Conventional Commits (`feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `build:`, `ci:`, `chore:`), scopes `core`, `web`, `ci`, `deps`.
  Breaking changes to formatter output use `feat(core)!:` and bump `STYLE_VERSION`.
- Every bug fix in the formatter comes with a new fixture reproducing it.
- Design decisions → `docs/adr/NNNN-title.md` (Context, Decision, Consequences; keep it short).
- Docs to maintain: README (with principles + non-goals), `CONTRIBUTING.md` (how to add a command or a fixture),
  `SECURITY.md`, `packages/web/build/security.txt` (template; the repo URL comes from `package.json` `"repository"`), `docs/style-guide.md`, `docs/runbook.md`,
  `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md` (hand-written in each release PR, `chore(release): prepare vX.Y.Z`).
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`. Build target ES2022; browser support = major browsers' versions from the last 2 years. No polyfills.

## 15. Definition of done (every PR)

- [ ] `npm run verify` passes locally
- [ ] New or changed formatter behaviour has fixtures; invariants still hold
- [ ] No new HTML insertion points (or justified, using `escape.ts`/DOM APIs, with an XSS test)
- [ ] No new runtime dependency (or an ADR exists)
- [ ] Size budget and Lighthouse scores still met
- [ ] Docs/CHANGELOG-relevant change reflected in the PR title

## 16. Build order (roadmap)

Step-by-step prompts, the tricky-input list and the PR review checklist are in `docs/playbook.md`.

0. **Bootstrap:** pin all workflow actions to SHAs with `pinact` (installed from its GitHub release with checksum verification,
   not via `npx`); pin zizmor/actionlint to exact versions.
   Scaffold workspaces, `.nvmrc`, TS config, ESLint, Prettier, Vitest, Playwright, size-limit, Lighthouse config, vite base path.
   Deploy a "hello" page to prove the pipeline works end to end.
1. **Lexer + highlighting:** lexer with full tests, then CodeMirror `StreamLanguage` and themes. (Shippable as a highlighter alone.)
2. **Formatter MVP:** parser + printer for pipes and subsearches, `verify()`, minify, invariant tests. Security policy live, Trusted Types enforcement proven (the `app-policy` module comes with 4.4).
3. **Toolbar:** settings, copy text/HTML/Markdown, versioned share links, XSS e2e suite. → **MVP launch.**
4. **Smarter formatting:** eval/case()/stats line-breaking, full command dictionary, hidden-character warnings, PWA/offline (with the Trusted Types `app-policy`). (The offline build in releases shipped with 1.0.0.)
5. **Later:** context modes (conf/xml/json/yaml), diff view, image export, team presets, SPL2, publish `core` to npm + CLI, browser/VS Code extensions.

Before starting a phase, check what's already done, then work in small PRs (one concern each).
