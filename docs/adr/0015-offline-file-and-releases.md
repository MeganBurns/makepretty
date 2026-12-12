# 0015. Offline single file, and releases from published GitHub Releases

Status: Accepted · Date: 2026-12-12

## Context

CLAUDE.md §8 promises an offline single-file build for air-gapped and locked-down machines, attached to every
release. The plan was vite-plugin-singlefile, run by release-please. Two problems:

- A file opened from `file://` can't load `script-src 'self'` scripts (module scripts from `file://` are blocked
  as cross-origin), so everything must be inlined. Inline scripts need a policy of their own.
- PRs opened by release-please with `GITHUB_TOKEN` don't trigger CI, so its release PRs could never pass the
  required checks without workarounds.

## Decision

**Offline build, no new dependency.**
- `vite build --mode offline` builds only the formatter into one script and one stylesheet, with `base: './'`.
- `packages/web/scripts/build-offline.ts` inlines them (and `theme-init.js`) into `dist-offline/makepretty.html`,
  using the pure functions in `packages/web/build/offline.ts`. The code is never rewritten: if it contains
  `</script`, `<!--` or `</style`, the build fails instead.
- Security policy (`offlineCsp()`):
  - `script-src` lists only the SHA-256 hashes of the inlined scripts: no `'self'`, `'unsafe-inline'` or `'unsafe-eval'`.
  - `connect-src`, `font-src`, `manifest-src` and `worker-src` are `'none'`.
  - The rest equals the site's policy, including `require-trusted-types-for 'script'` and `trusted-types app-policy`.
    The referrer `<meta>` is the same too.
- `style-src 'unsafe-inline'`, no style hashes. CodeMirror (style-mod) adds a `<style>` element to `document` at
  runtime, and any hash in `style-src` turns `'unsafe-inline'` off, which would leave the editor unstyled. This is the
  same trade-off as the site (ADR 0003).
- Icons, the manifest and canonical/social tags are left out. Links to About, Privacy and the Style guide point at
  the live site (`package.json` `homepage`): plain links that fetch nothing until clicked.
- Checks:
  - `offlineProblems()` runs on every build. It recomputes the hashes from the file and fails on a stale or extra
    hash, any external URL other than links to our site and repo, `<link>`, `on*=` and `javascript:`.
  - `e2e/offline.spec.ts` opens the file from `file://` with the network blocked, in all three browsers.
- `build:offline` is part of `ci:check`, so CI, deploy and release all build it the same way.

**Licence notices** (MIT asks that they travel with every copy).
- `packages/web/build/notices.ts` collects the copyright and licence text of every runtime package in
  `package-lock.json`, from each package's own `LICENSE`. Tree-shaken packages are listed too; listing an extra one is harmless.
  The build fails on a licence outside the CLAUDE.md §3 list, on a missing `LICENSE`, or if the bundle contains a package
  that isn't a runtime dependency.
- Site: `THIRD_PARTY_NOTICES.txt` at the site root. Every bundled script starts with a `/*! … */` banner pointing to it,
  added with Rolldown's `postBanner`, after minifying and before content hashing.
- Offline file: the same text in an HTML comment right after the security `<meta>` tags. It is outside every script, so
  the hashes are unchanged, and `<meta charset>` stays in the first 1024 bytes. Text that could end the comment stops
  the build.
- `check-dist` (site) and `offlineProblems()` (offline file) check the notices are present and complete.

**Releases.**
- `.github/workflows/release.yml` runs on `release: published`, so a person cuts each release by hand (runbook
  "Cutting a release").
- It is split into two jobs:
  - An unprivileged build job (`contents: read`) checks out the tag, checks that it matches `package.json`, runs
    `ci:check` and writes the offline file, `sbom.spdx.json` and `SHA256SUMS.txt`.
  - A privileged job (`contents: write`, `id-token: write`, `attestations: write`) only downloads them, attests them
    and uploads them with `gh`. It never checks out code or runs npm.
- release-please and its config are removed. `CHANGELOG.md` is written by hand in the release PR.

## Consequences

- No new dependencies, but `offline.ts` is ours to maintain if Vite's HTML output changes. The build fails loudly
  rather than shipping a broken file.
- The offline file is about 385 KB (about 120 KB gzipped), licence notices included. It has no service worker, so it doesn't update itself:
  users download new releases.
- Release assets are added after the release is published, so GitHub's "immutable releases" setting must stay off.
  If that is ever wanted, switch to drafting releases from a `workflow_dispatch` run.
- Version bumps and the changelog are manual: the release PR is `chore(release): prepare vX.Y.Z`.
