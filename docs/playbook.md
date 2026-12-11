# Claude Code build playbook

How to build this project with Claude Code: one phase at a time, one pull request per step.
CLAUDE.md holds the rules; this file holds the order of work and the prompts to use.

---

## How to work each session

1. **One step = one branch = one PR.** Start a fresh session (or `/clear`) for each step so the context stays focused on that step.
2. **Plan first.** Press Shift+Tab to enter plan mode, paste the prompt, read the plan, fix anything wrong, *then* let it build.
3. **Tests before code** for anything in `packages/core`: ask for the fixtures and failing tests first, review them, then the implementation.
4. **Make it prove it's done.** Every prompt ends with acceptance criteria. Claude should run `npm run verify` and show the output. "It should work" doesn't count as done.
5. **Review the diff yourself** using the checklist at the bottom before merging. Squash-merge with a Conventional Commit title.
6. **When the build goes off track:** stop, `/clear`, and restate the step with the specific correction. Don't keep arguing in a long, muddled session.

Slash commands included in `.claude/commands/`:
- `/phase-check` — checks a branch against CLAUDE.md before you open the PR
- `/add-fixture <description or paste>` — adds a formatter test case properly
- `/security-review` — independent security pass using a subagent that hasn't seen the work

---

## Phase 0 — Bootstrap (goal: CI green, "hello" page live)

### 0.1 Pin the actions
```
Read CLAUDE.md. Pin every `uses:` in .github/workflows/*.yml (ci.yml, deploy.yml) to a full commit SHA with a trailing
`# vX.Y.Z` comment using `pinact` (download its release binary and verify the checksum; do NOT use npx).
Pin zizmor (in ci.yml) and actionlint to exact versions. While doing so, verify each action/version
exists and is current, especially zizmor's `--format=github` flag. Fix anything outdated. Don't change any
workflow logic beyond that, and don't touch docs/later/ (those files get pinned when they are restored).
Show me a table of action → version → SHA.
```

### 0.1b Supply-chain baseline (read CLAUDE.md §6a first)
```
Confirm `npm --version` is ≥ 12 (stop and tell me if not). Set packageManager and engines.npm accordingly.
Keep the committed .npmrc. Add lockfile-lint (registry.npmjs.org + https only) to `npm run lint`, and confirm the existing
`npm audit signatures` steps in ci.yml and deploy.yml pass (release.yml is parked in docs/later/). Add a "Compromised dependency"
section to docs/runbook.md from CLAUDE.md §6a. Ask me before installing any package.
```

### 0.2 Workspace and tooling
```
Read CLAUDE.md §4, §12, §14. Scaffold the npm workspaces monorepo (packages/core, packages/web), .nvmrc with
current Node LTS, root package.json with every script in §12 (stub the ones whose tools come in 0.4, but make them exit 0
with a clear "not yet configured" message only until then), strict tsconfig with project references,
ESLint flat config including eslint-plugin-no-unsanitized and the bans in §6, Prettier, Vitest.
Add a trivial core export with one passing test. Acceptance: `npm ci && npm run verify` passes from a clean clone.
```

### 0.3 Web shell + security policy + base path
```
Read CLAUDE.md §6, §7, §8. Create packages/web with Vite: base path from BASE_PATH; a static HTML/CSS shell
(toolbar placeholder + editor-sized box, no layout jumping); a small Vite plugin that injects the security-policy
<meta> tag and the referrer <meta> tag in production builds only; the footer disclaimer and version stamp; a custom 404.html.
No CodeMirror yet. Acceptance: `npm run build` output contains the exact policy from §6, has no inline scripts,
and works when served under /some-base/.
```

### 0.4 Test and budget tooling
```
Read CLAUDE.md §7, §11. Configure Playwright (chromium/firefox/webkit projects, webServer = vite preview of
existing dist, baseURL respects BASE_PATH, 1 retry in CI, trace on failure), a separate smoke config that targets
SMOKE_URL with up to 2 minutes of retries, @axe-core/playwright, a no-outbound-requests test, size-limit (200 KB compressed
JS), and lighthouserc.json (staticDistDir, the thresholds in §7). Replace the 0.2 stubs with the real scripts.
Acceptance: `npm run verify` runs every one of them for real and passes.
```

### 0.5 Docs
```
Create README (principles + non-goals from CLAUDE.md §1–2), CONTRIBUTING.md, SECURITY.md,
packages/web/build/security.txt (template, generated into dist from package.json "repository"), THIRD_PARTY_NOTICES.md, docs/runbook.md (rollback + service
worker kill switch), docs/style-guide.md (placeholder headings), and ADRs 0001-stack, 0002-no-framework,
0003-csp-tradeoffs. Keep each short.
```

**Then, by hand:** do the repo settings in CLAUDE.md §13 (including CodeQL default setup), merge, and confirm the deploy works and the smoke test passes on the live URL.

---

## Phase 1 — Lexer and highlighting (goal: a working highlighter)

### 1.1 Lexer tests first
```
Read CLAUDE.md §5. Write tests only (no implementation yet) for packages/core/src/lexer.ts: a table of
input → expected token list covering every case in docs/playbook.md "Tricky inputs". Include tests that
the lexer never throws (fast-check, FUZZ_RUNS), that start/end positions reproduce the exact input when
concatenated, and that a 1 MB input lexes in under 200 ms. Show me the test table before anything else.
```

### 1.2 Lexer implementation
```
Implement packages/core/src/lexer.ts to pass the tests from 1.1. Hand-written character scanner,
no regex with nested repetition, O(n). Unclosed strings/macros run to end of input. Acceptance: all
lexer tests pass, coverage ≥ 95% on lexer.ts, `npm run verify` green.
```

### 1.3 Command dictionary
```
Read CLAUDE.md §3 and §5 "Command dictionary". Create data/commands.yaml written entirely in our own words
(do NOT copy Splunk docs or searchbnf.conf) for the ~80 most common commands, a JSON Schema for it, a
build step that validates it and compiles it to JSON, and a CI-failing test if the YAML is invalid.
```

### 1.4 CodeMirror highlighting
```
Read CLAUDE.md §4 and §10. In packages/web add CodeMirror 6 with a StreamLanguage adapter that uses
core's lexer (no separate grammar), mounted into the shell's reserved box. Add themes as CSS custom
properties: Splunk-like light/dark, high contrast, colourblind-safe. Highlight the hidden characters in §6.
Acceptance: axe passes, no layout jumping, JS stays under the size budget, the Trusted Types question noted in an ADR.
```

---

## Phase 2 — Formatter MVP (goal: correct, safe formatting)

### 2.1 Parser
```
Read CLAUDE.md §5. Tests first, then packages/core/src/parser.ts building the Pipeline tree. Iterative or
explicitly depth-limited (50) — a test with 10,000 nested '[' must not crash. Unknown commands pass through;
unbalanced brackets produce diagnostics with positions.
```

### 2.2 Printer, verify, minify
```
Implement printer.ts (pipes on new lines, subsearch indentation, the options in §5), verify.ts
(the token-equivalence check), and minify(). format() must call verify() and fall back to the original text
plus a diagnostic if the check fails. Add fast-check tests for all four invariants in §5.
```

### 2.3 Expected-output test set
```
Build tests/fixtures with at least 60 realistic queries in pairs (NAME.spl + NAME.formatted.spl) spanning
search, stats, eval/case, tstats/datamodel, rex, lookups, macros, dashboard tokens, nested subsearches, comments,
and CRLF input. Write them yourself or adapt the open-source Splunk Security Content detections (Apache-2.0,
credited in THIRD_PARTY_NOTICES). Add a test that runs every pair.
Show me 5 of the formatted outputs for style review before finishing.
```

### 2.4 Trusted Types live ✅ complete

Done as "prove enforcement, defer the policy": `e2e/trusted-types.spec.ts` shows innerHTML, eval and
`new Function` are blocked, only `app-policy` may be created, and normal use (type, paste, highlight, hidden
characters) raises no violation. `check-dist` and `html-plugins.test.ts` pin the `trusted-types` names to
CLAUDE.md §6. `web/src/trusted-types.ts` is **deferred to 4.4** (audit SEC-1): nothing needs a policy until the
service worker does, and an unused policy would only widen what's allowed.

```
Read CLAUDE.md §6 Trusted Types. Add web/src/trusted-types.ts with the single app-policy, turn on the full
policy, and add Playwright tests that fail on any `securitypolicyviolation`. If CodeMirror or anything else
violates it, stop and report exactly what and where before changing the policy.
```

---

## Phase 3 — Toolbar, copy, share (goal: MVP launch)

### 3.1 State, toolbar, shortcuts
```
Read CLAUDE.md §9, §10. Single state object, toolbar (Format, Minify, Copy text, Copy HTML, Copy Markdown,
Share), Ctrl/Cmd+Shift+F, `?` cheat sheet, settings drawer (the ~5 options), local storage persistence
with key-allowlist validation, example-query menu, empty/error/oversize states, "Copied ✓ (format)" toast.
```

### 3.2 Copy formats
```
Implement copy-as-HTML (DOM methods or core/escape.ts only, inline styles from theme tables), copy-as-Markdown
(fence longer than any backtick run inside the query), and plain text. Unit tests plus fast-check round trips.
Manually verified paste targets listed in the PR: Outlook, Teams, Confluence, Slack, Google Docs.
```

### 3.3 Share links
```
Implement share.ts with the #v1: format from CLAUDE.md §9: size caps, version check, an upgrade path,
the warning that the link contains the query, and the optional redact toggle. Add tests including malformed, oversized
and decompression-bomb inputs.
```

### 3.4 XSS and privacy e2e suite
```
Read CLAUDE.md §6 and §11. Build e2e/xss/: run a payload list (script tags, attribute breakouts,
</textarea>, ]]>, javascript: URLs, SVG onload, text-direction override and zero-width characters, 1 MB and deeply nested input) through every input
route (typing, paste, drag-drop file, share link, settings import) and assert every condition in §11.
Also the no-outbound-requests test across all flows.
```

### 3.5 Launch content
```
About, Privacy, Style guide pages (static), SEO title/description/FAQ section, Open Graph image, favicon, manifest
icons, footer links. Lighthouse thresholds must still pass.
```

### 3.6 Restore launch CI
```
Read CLAUDE.md §13 and docs/later/README.md. Restore the Firefox/WebKit e2e matrix, the lighthouse job and (if not
already back) the dependency-review job into ci.yml, exactly as parked: same permissions, harden-runner,
persist-credentials: false, matrix values passed through env:. Pin every new `uses:` to a full SHA with pinact.
Update CLAUDE.md §13 and the README table, and list the check names I must add to the branch ruleset.
Acceptance: actionlint and zizmor clean, all three e2e browsers and Lighthouse green on the PR.
```

**Before launch:** run `/security-review` and have 5 real Splunk users try it. Then restore `release.yml` and the
`pr-title` job from docs/later/ (same steps as 3.6), and tag the first release.

---

## Phase 4 — Polish (after launch)

- 4.1 Long-list breaking for eval / case() / stats (bump STYLE_VERSION if any existing fixture output changes)
- 4.2 Full command dictionary + deprecated flags + dictionary version in footer
- 4.3 Hidden-character "fix" button + share-link warning banner
- 4.4 PWA (registerType 'prompt'), kill-switch worker, runbook steps tested, plus `web/src/trusted-types.ts` with the
  single `app-policy` (createHTML/createScript throw; createScriptURL allows only the exact, base-path-aware SW URL) —
  audit SEC-1. Extend `e2e/trusted-types.spec.ts` to cover SW registration and vite-plugin-pwa
- 4.5 Offline single-file build (`build:offline`) and a check that it works with no network at all
- 4.6 Error boundary with "Copy diagnostics" (never includes the query unless the user ticks a box)
- 4.7 Restore `scheduled.yml` from docs/later/ (weekly heavy fuzz, live smoke, `npm audit`) once `SITE_URL` is set

## Phase 5 — Later

Context modes (conf / xml / json / yaml), diff view, image export, team presets, SPL2, `core` on npm + CLI,
browser and VS Code extensions. Each starts with an ADR.

---

## Tricky inputs (lexer/formatter must handle all of these)

```spl
index=main "error | timeout" | stats count            # pipe inside quotes
search "[not a subsearch]"                             # bracket inside quotes
eval msg="he said \"hi\"" | table msg                  # escaped quotes
search "unclosed                                       # unclosed string → runs to end
`my_macro(1,"x")` | `comment("explain this")`          # macros + comment macro
| makeresults ```inline comment```                     # triple-backtick comment
index=$idx_tok$ earliest=$time.earliest$               # dashboard tokens
earliest=-7d@d latest=now host=web*                    # time modifiers, wildcards
rex field=_raw "(?<user>[^|\]]+)\|"                    # regex with | and ] — copy exactly
eval score=if(a>1 AND b!=2, 'field name' + 1, null())  # single-quoted field reference
eval x=case(s>=500,"err", s>=400,"warn", true(),"ok")  # case() list
eval full=first." ".last                               # . concatenation
search error and timeout                               # lowercase 'and' = plain term, not boolean
| tstats count from datamodel=Web where Web.status=500 by Web.src
index=a [search index=b [search index=c | fields id] | fields id]   # nested subsearches
user.name=alice src_ip=10.0.0.1 NOT (status=200 OR status=304)
```
Also: CRLF and tab whitespace, empty input, input that is only whitespace or comments, a leading pipe on the first line,
smart quotes and text-direction override characters pasted from Outlook, 10,000 nested `[`, and a 1 MB single line.

---

## Your review checklist (every PR, before merging)

- [ ] CI green; Claude showed `npm run verify` output
- [ ] Search the diff for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `Function(`, `document.write` → should be none
- [ ] Any change to `*.formatted.spl` files is intentional (and STYLE_VERSION bumped if existing output changed)
- [ ] No new runtime dependency, or there's an ADR
- [ ] Bundle size and Lighthouse scores unchanged or better (the `check` and `lighthouse` CI jobs, or `npm run size` and `npm run lhci` locally)
- [ ] Nothing copied from Splunk docs or `searchbnf.conf`
- [ ] PR title is a Conventional Commit (checked by hand until the `pr-title` job is restored)
