# Parked CI/CD

These workflows and jobs were part of the original scaffold. They are parked here to keep the MVP pipeline
small. GitHub only runs files in `.github/workflows/`, so nothing in this folder runs.

Active for the MVP: `ci.yml` (`workflow-lint`, `check`, `e2e (chromium)`) and `deploy.yml`.
CodeQL uses GitHub's **default setup** (Settings → Code security → CodeQL analysis → Default, JavaScript/TypeScript + Actions), so there is no workflow file for it.

## When to restore each

| Item | What it does | Restore when | How |
|---|---|---|---|
| Firefox + WebKit e2e | Runs Playwright on all three engines | **Before MVP launch**, together with the XSS suite (playbook 3.4). XSS and no-outbound-requests checks must pass on every engine. | Snippet below |
| `ci-lighthouse.yml` | Lighthouse CI budgets (CLAUDE.md §7) | **Before MVP launch** (playbook 3.5). Until then Lighthouse is not measured: `npm run lhci` is a placeholder that skips. Configure `lighthouserc.json` and the `lhci` script when restoring. | Paste the job into `ci.yml` |
| `ci-dependency-review.yml` | Blocks PRs that add vulnerable or wrongly licensed deps | When the **first runtime dependency** lands (CodeMirror, playbook 1.4) or the repo starts accepting outside PRs, whichever comes first | Paste the job into `ci.yml` |
| `ci-pr-title.yml` | Enforces Conventional Commit PR titles | **Together with `release.yml`**, because release-please builds the changelog from squash-merge titles. Also when outside contributors arrive. Until then, check titles by hand. | Paste the job into `ci.yml` |
| `release.yml` | release-please, offline build, SBOM, checksums, provenance attestations | When you **tag the first release** (end of Phase 3). Restore `pr-title` in the same PR. | `git mv docs/later/release.yml .github/workflows/` and delete the PARKED line |
| `scheduled.yml` | Weekly heavy fuzzing (20 000 runs), live smoke test, `npm audit` | **After launch**, once the `SITE_URL` repo variable is set (Phase 4) | `git mv docs/later/scheduled.yml .github/workflows/` and delete the PARKED line. `ci.yml` still has the `workflow_call` trigger it needs. |

**release-please gotcha:** PRs opened by release-please using `GITHUB_TOKEN` don't trigger CI. Either close and
reopen the release PR to run checks, or switch to a GitHub App token with minimal permissions. Record the choice in an ADR.

### Firefox + WebKit matrix

In `ci.yml`'s `e2e` job, change it back to:

```yaml
  e2e:
    name: e2e (${{ matrix.browser }})
    # ...
    strategy:
      fail-fast: false
      matrix:
        browser: [chromium, firefox, webkit]
    steps:
      # ...
      - name: Install Playwright browser
        env:
          BROWSER: ${{ matrix.browser }}
        run: npx playwright install --with-deps "$BROWSER"
      - name: Playwright (functional, XSS, no-egress, a11y)
        env:
          BROWSER: ${{ matrix.browser }}
        run: npm run test:e2e -- --project="$BROWSER"
      - if: failure()
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: playwright-report-${{ matrix.browser }}
          # ...
```

Pass the browser through `env:`. Don't put `${{ matrix.browser }}` directly in `run:` (CLAUDE.md §13).

## Restore checklist (every item)

1. Move the file back or paste the job in, and remove the parked header comments.
2. **Refresh the SHA pins** with pinact (`pinact run -u --min-age 7 <file>`). Everything here was pinned on 2026-11-25,
   but Dependabot and zizmor only scan `.github/workflows/`, so pins in this folder go stale.
3. Keep the job's `permissions` exactly as written here. Jobs that run npm get `contents: read` only. Privileged jobs
   (`publish-release`) never check out code or run npm.
4. Add the job's check name to the `main` branch ruleset as a required check.
5. Update CLAUDE.md §13 and remove the item from this table.
