# Runbook

Incident steps for the live site and the supply chain. Keep each section short enough to follow under stress.

> **Done (2026-11-26): repo renamed to makepretty** (CLAUDE.md §3 forbids "splunk" in the repo name). If it is renamed
> again for the final name: the slug lives only in the root `package.json` `"repository"` field, so (1) rename on GitHub,
> (2) update `package.json` `"repository"` and the `SECURITY.md` link (a test fails until they match), (3) update the
> `SITE_URL` repo variable, (4) update the site address in `package.json` `"homepage"` and the README links.
> `security.txt`, `robots.txt`, `sitemap.xml` and the canonical links are generated from `package.json` at build time.

## Cutting a release

Releases are cut by hand. Publishing a GitHub Release runs `.github/workflows/release.yml`, which builds
`makepretty.html` (the offline file), `sbom.spdx.json` and `SHA256SUMS.txt` from the tag, attests their build
provenance and attaches them to the release (ADR 0015). The examples use `v1.0.0`.

### 1. Prepare (a normal PR)

1. Branch `release/vX.Y.Z` from `main`. Set `"version"` in the root, `packages/core` and `packages/web` `package.json`
   files, and the `@makepretty/core` dependency in `packages/web`. Update the same fields in `package-lock.json` by hand,
   then check `npm ci` accepts it.
2. Add the `## X.Y.Z — YYYY-MM-DD` section to `CHANGELOG.md`, in plain words. If formatted output changed since the last
   release, `STYLE_VERSION` must already have been bumped (CLAUDE.md §5).
3. `npm run verify`, then open the PR titled `chore(release): prepare vX.Y.Z`. Merge it once every check passes, and wait
   for the deploy to finish.

### 2. Tag and publish

```sh
git switch main && git pull --ff-only
git log -1 --oneline                         # must be the merged release PR
git tag -s v1.0.0 -m "v1.0.0"                # -a instead of -s if you don't sign tags
git push origin v1.0.0
awk '/^## 1\.0\.0 /{f=1; next} /^## /{f=0} f' CHANGELOG.md > /tmp/notes.md
gh release create v1.0.0 --verify-tag --title "v1.0.0" --notes-file /tmp/notes.md
gh run list --workflow release.yml --limit 1  # then: gh run watch <run-id>
```

The workflow fails straight away if the tag isn't `v` + the `package.json` version.

### 3. Check what was published

```sh
REPO="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"   # run inside the clone
mkdir v1.0.0 && cd v1.0.0
gh release download v1.0.0 --repo "$REPO"
sha256sum --check SHA256SUMS.txt             # every line must say OK
for f in makepretty.html sbom.spdx.json SHA256SUMS.txt; do
  gh attestation verify "$f" --repo "$REPO" \
    --signer-workflow "$REPO/.github/workflows/release.yml" \
    --source-ref refs/tags/v1.0.0
done
```

`gh attestation verify` must report a verified attestation for each file, signed by `release.yml` running on the
tag. A file that fails either check must not be offered to anyone: delete the asset (`gh release delete-asset`)
and find out why. Then open the downloaded `makepretty.html` from disk with Wi-Fi off, and format a search.

### If the workflow fails

- Something flaky: `gh run rerun <run-id> --failed`. Uploads use `--clobber`, so a re-run replaces any assets that
  were already attached.
- A real problem in the release: fix it on `main` with a new PR, then release the next patch version. Don't move a
  published tag.

Keep GitHub's **immutable releases** setting off: the workflow attaches files after the release is published, and
immutable releases would refuse them.

### Tag protection (one-time setup)

Release tags must only come from you. Settings → Rules → Rulesets → **New tag ruleset**:
- Name `release tags`, enforcement **Active**, target tags matching `v*`.
- Bypass list: **Repository admin** only.
- Rules: **Restrict creations**, **Restrict updates**, **Restrict deletions**, **Block force pushes**.

Classic "tag protection rules" are deprecated: use the ruleset. With it in place, only an admin can create or move
`v*` tags, so nobody else can trigger a release build from a commit you didn't choose. The workflow also needs no
tag-write access itself.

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

## Bumping npm

npm is installed by `scripts/setup-npm.sh` (dev container and every CI job) from the registry tarball, after checking it
against the sha512 in package.json `packageManager` (`npm@X.Y.Z+sha512.<hex>`, corepack's format). To bump:

1. Wait out the 7-day release age (CLAUDE.md §6a) and read the npm release notes.
2. Get the hash two ways and check they agree:
   - `npm view npm@X.Y.Z dist.integrity` gives `sha512-<base64>`; convert it to hex with
     `node -p "Buffer.from('<base64>', 'base64').toString('hex')"`.
   - `curl -fsSLo npm.tgz https://registry.npmjs.org/npm/-/npm-X.Y.Z.tgz && sha512sum npm.tgz`.
3. Set `"packageManager": "npm@X.Y.Z+sha512.<hex>"` and run `bash scripts/setup-npm.sh`. A wrong hash stops with
   "sha512 mismatch" and installs nothing.
4. `npm test` (`tests/devcontainer.test.mjs` checks the format), then open a PR.

## Bumping zizmor

`ci.yml`'s `workflow-lint` job downloads zizmor's Linux x86_64 release binary and checks it with `sha256sum --check`
before running it. The version and hash are the step's `ZIZMOR_VERSION` and `ZIZMOR_SHA256`. Dependabot doesn't update them.

1. Pick the release on https://github.com/zizmorcore/zizmor/releases (7 days old or more).
2. Get the SHA-256 two ways and check they agree:
   - GitHub's asset digest: `curl -fsSL https://api.github.com/repos/zizmorcore/zizmor/releases/tags/vX.Y.Z`, and read
     `digest` for `zizmor-x86_64-unknown-linux-gnu.tar.gz`.
   - Download that asset and run `sha256sum` on it.
3. Update both env values, then run the binary on `.github/workflows` locally; fix or suppress any new findings.

## Bumping the dev container

`.devcontainer/devcontainer.json` pins the base image by the digest of its multi-arch index, and installs exactly the
Node.js version in `.nvmrc` (`tests/devcontainer.test.mjs` fails if they differ).

- **Node:** change `.nvmrc` and the node feature's `"version"` together.
- **Base image:** get the new digest with
  `curl -sI -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' https://mcr.microsoft.com/v2/devcontainers/base/manifests/bookworm | grep -i docker-content-digest`,
  set `"image": "mcr.microsoft.com/devcontainers/base:bookworm@sha256:<digest>"`, then rebuild the container and run `npm run verify`.
- Features are pinned by `.devcontainer/devcontainer-lock.json`; the Dev Containers CLI updates it.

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
