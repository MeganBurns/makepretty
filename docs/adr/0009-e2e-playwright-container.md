# 0009. Run Playwright jobs inside the digest-pinned Playwright container image

Status: Accepted · Date: 2026-12-04

## Context

CI's e2e job sometimes spent ~17 minutes on `npx playwright install --with-deps chromium`. Most
of that time is the apt install of the browser's OS libraries. The tests themselves take ~6 s.
`deploy.yml`'s `build` and `smoke` jobs ran the same install. No job had a `timeout-minutes`, so a
stuck step could run for up to 6 hours.

## Decision

- The image is used **for testing only**: `ci.yml` `e2e`, `deploy.yml` `e2e` and `deploy.yml` `smoke`
  run in `mcr.microsoft.com/playwright:v<@playwright/test version>-noble@sha256:<index digest>`, with
  `options: --user 1001` (Playwright's documented setup; it matches the runner uid, so checkout,
  setup-node's tool cache and `npm install -g` stay writable, and Chromium doesn't run as root).
  The install step is removed. The tag is there for readability; the multi-arch index digest is
  what pins the image.
- Nothing else changes in those jobs: harden-runner, `permissions`, `persist-credentials: false`,
  setup-node (Node still comes from `.nvmrc`, not the image), `npm ci`, `npm audit signatures`.
- **The deploy `build` job never runs in the image.** It runs on the plain runner, builds `dist`
  once, and uploads it twice: as the Pages artifact, and as a plain `web-dist` artifact (both with
  `include-hidden-files: true`, so the tested copy has `.well-known/security.txt` too). A separate
  read-only `e2e` job in the image downloads `web-dist` and tests it, serving under the build's
  `base_path`, which `build` passes on as a job output. `deploy` needs `[build, e2e]` and ships the
  untouched Pages artifact. This keeps "build once, test that exact build" with no third-party image
  on the path that produces the live site. (An earlier draft ran the whole deploy `build` job in the
  image, because `container:` is set per job. Rejected for that reason.)
- Every job in `ci.yml` and `deploy.yml` has a `timeout-minutes`.
- **Keeping the image in step with `@playwright/test`:** Dependabot can't bump a workflow's
  `container.image` in the same PR as an npm package. So:
  - `tests/playwright-image.test.mjs` fails `check` unless every image reference uses the exact
    `@playwright/test` version and a `@sha256:` digest. It prints the command for getting the digest.
  - `.github/dependabot.yml` keeps `@playwright/test` out of the dev-dependencies group, so each bump
    is its own PR. Add the digest commit to that PR (steps in `docs/runbook.md`, "Bumping Playwright").

## Consequences

- No apt step, and the browser comes from the image, not from a download at CI time.
- One more third-party artifact in the pipeline: Microsoft's image, pinned by digest and reviewed
  when it is bumped. It only runs tests, in jobs with read-only permissions, and never builds what ships.
- Deploys take a little longer: the e2e job repeats `npm ci` on a fresh runner (cache-free, like the
  rest of deploy.yml).
- harden-runner in container jobs: check the first runs' harden-runner logs. If it reports reduced
  monitoring for container jobs, record that here. It still runs either way.
- If `--user 1001` turns out to break a step, the fallback is root with `HOME=/root` (Playwright's
  documented alternative). Record the switch here.
- Firefox/WebKit (parked, `docs/later/README.md`) need no install step either: the image has all three browsers.
