# Runbook

Incident steps for the live site and the supply chain. Keep each section short enough to follow under stress.

> **Done (2026-11-26): repo renamed to makepretty** (CLAUDE.md §3 forbids "splunk" in the repo name). If it is renamed
> again for the final name: the slug lives only in the root `package.json` `"repository"` field, so (1) rename on GitHub,
> (2) update `package.json` `"repository"` and the `SECURITY.md` link (a test fails until they match), (3) update the
> `SITE_URL` repo variable, (4) update the site address in `package.json` `"homepage"` and the README links.
> `security.txt`, `robots.txt`, `sitemap.xml` and the canonical links are generated from `package.json` at build time.

## Rollback

Use this when a deploy breaks the live site.

1. **Preferred: revert.** Open a PR that reverts the bad commit (`git revert <sha>`), merge it, and `deploy.yml`
   rebuilds and redeploys automatically.
2. **Faster: redeploy the last good build.** Actions → Deploy → the run for the last good commit → **Re-run jobs**.
   Build artifacts are kept for 30 days; older than that, use option 1.
3. **Check it worked:** the deploy's smoke test must pass. To re-check by hand:
   `SMOKE_URL=<live url> npm run test:smoke`. Remember Pages caches files for up to 10 minutes.
4. If users are still stuck on the broken version after that, the service worker is serving it: see below.

## Service worker kill switch

_Not tested yet: the service worker arrives in Phase 4.4. Test these steps then and update this section._

Use this when a broken service worker keeps serving a bad version even after a fixed deploy.

1. Replace the service worker file at the URL browsers registered (the same path and name vite-plugin-pwa produced)
   with the contents of `packages/web/public/sw-kill.js`. The kill-switch worker clears our caches, unregisters itself
   and reloads open tabs.
2. Deploy as usual and wait for browsers to fetch the new worker (on their next visit; Pages caches for up to 10 minutes).
3. Once the fix is confirmed, restore the normal service worker in a follow-up deploy.

## Bumping Playwright

CI runs Playwright in `mcr.microsoft.com/playwright:v<version>-noble@sha256:<digest>` (ADR 0009). Dependabot
opens `@playwright/test` bumps as their own PR, and `tests/playwright-image.test.mjs` fails until the image matches. In that PR:

1. Get the new image's index digest:
   `curl -sI -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' https://mcr.microsoft.com/v2/playwright/manifests/v<version>-noble | grep -i docker-content-digest`
2. Replace every `mcr.microsoft.com/playwright:` reference in `.github/workflows/ci.yml` and `deploy.yml` with the new tag and digest.
3. `npm test` passes, then push to the Dependabot branch.

## Compromised dependency

Use this when a package we depend on (directly or transitively, runtime or dev) is reported malicious or hijacked,
e.g. a Shai-Hulud-style worm release.

### 1. Did the bad version ever reach us?

- Search `package-lock.json` on `main` **and its git history** for the package and version:
  `git log -p -S '"node_modules/<pkg>"' -- package-lock.json`.
- Search open PR branches and Dependabot PRs too: CI ran `npm ci` on them.
- Check CI logs (Actions → each workflow run since the bad version was published) for the version being installed.
- Check every dev machine and dev container that ran `npm ci` / `npm install` in that window.

If the bad version **never** appears anywhere: pin or override away from it, and you're done.

### 2. If it ever ran, treat that machine or runner as compromised

Do all of these, even if nothing looks wrong:

1. **Revoke GitHub sessions and tokens:** sign out all sessions, revoke personal access tokens, and `gh auth logout`
   on affected machines. Re-authenticate only from a clean environment.
2. **Rotate SSH keys** (GitHub authentication and signing keys) and any other credentials the machine could read
   (`~/.npmrc` tokens, cloud credentials, `.env` files).
3. **Check the GitHub account** for anything you didn't create: repositories, workflows (`.github/workflows/`
   in every repo), deploy keys, OAuth apps, GitHub Apps, webhooks, Actions secrets/variables, and recent releases.
4. **Check `.claude/` and `.vscode/` across all your repos.** Worms plant files there to re-run on the next session.
5. **Rebuild from a clean environment:** delete and recreate the dev container (or reinstall the machine).
   Don't reuse `node_modules/` or the npm cache.

### 3. Fix the repo

- Move to a known-good version in `package.json` / `package-lock.json`. Review the lockfile diff by hand:
  every `resolved` URL must be `https://registry.npmjs.org/` (`npm run lint` checks this).
- If the fixed version is younger than 7 days, use the urgent-fix path:
  `npm install <pkg>@<ver> --min-release-age=0`, then review the lockfile diff by hand.
- Run `npm ci` and `npm audit signatures` in the clean environment.
- If a runtime dependency (`@codemirror/*`, `lz-string`) was affected and a build shipped with it: redeploy a clean build
  straight away (see Rollback) and review the code diff with `npm diff --diff=<pkg>@<old> --diff=<pkg>@<new>`.
- Write down what happened and when, in a short incident note (issue or ADR).
