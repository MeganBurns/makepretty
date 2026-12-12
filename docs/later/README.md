# Parked CI/CD

These workflows and jobs were part of the original scaffold. They are parked here to keep the MVP pipeline
small. GitHub only runs files in `.github/workflows/`, so nothing in this folder runs.

Active: `ci.yml` (`workflow-lint`, `check`, `e2e (chromium)`, `e2e (firefox)`, `e2e (webkit)`, `lighthouse`,
`dependency-review`), `deploy.yml` and `release.yml` (restored for 1.0.0, without release-please: ADR 0015).
CodeQL uses GitHub's **default setup** (Settings → Code security → CodeQL analysis → Default, JavaScript/TypeScript + Actions), so there is no workflow file for it.

## When to restore each

| Item | What it does | Restore when | How |
|---|---|---|---|
| `ci-pr-title.yml` | Enforces Conventional Commit PR titles | When outside contributors arrive. Until then, check titles by hand. (The changelog is hand-written, so releases don't depend on it.) | Paste the job into `ci.yml` |
| `scheduled.yml` | Weekly heavy fuzzing (20 000 runs), live smoke test, `npm audit` | **After launch**, once the `SITE_URL` repo variable is set (Phase 4) | `git mv docs/later/scheduled.yml .github/workflows/` and delete the PARKED line. `ci.yml` still has the `workflow_call` trigger it needs. |

## Restore checklist (every item)

1. Move the file back or paste the job in, and remove the parked header comments.
2. **Refresh the SHA pins** with pinact (`pinact run -u --min-age 7 <file>`). Everything here was pinned on 2026-11-25,
   but Dependabot and zizmor only scan `.github/workflows/`, so pins in this folder go stale.
3. Keep the job's `permissions` exactly as written here. Jobs that run npm get `contents: read` only. Privileged jobs
   (`publish-release`) never check out code or run npm.
4. Add the job's check name to the `main` branch ruleset as a required check.
5. Update CLAUDE.md §13 and remove the item from this table.
