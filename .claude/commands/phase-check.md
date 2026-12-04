Check the current branch against CLAUDE.md before I open a PR.

1. Run `git diff main...HEAD --stat`, then read the full diff.
2. Run two clean-state passes (`test:e2e`/`lhci`/smoke are out of scope — the separate `e2e` and
   `deploy` smoke jobs' concern). Before each pass, run `git status --short`; if it's not empty,
   stop and tell the user rather than running `git clean` (it only removes untracked/ignored
   files, never modifies anything tracked, but don't risk discarding untracked work-in-progress
   without asking).
   - **2a — CI order** (mirrors `.github/workflows/ci.yml`'s `check` job): `git clean -fdx -e
     node_modules`, then `npm ci`. Then, in order, report pass/fail for each: `npm run lint`,
     `npm run typecheck`, `npm run test:perf`, `npm run ci:check` (runs test, build, size).
   - **2b — deploy order, the regression guard** (mirrors `.github/workflows/deploy.yml`'s
     `build` job): clean again (`git clean -fdx -e node_modules`, then `npm ci`) and run
     **`npm run ci:check` first, with no lint/typecheck/test:perf run before it**. This is the
     check that catches `@makepretty/core` (or any workspace package) failing to resolve without
     a prior build — exactly the bug that once made `deploy.yml` fail while `ci.yml` passed.
3. Check against CLAUDE.md:
   - §4 architectural rules (core has no DOM imports; one lexer; no unapproved runtime deps)
   - §5 safety invariants still tested; STYLE_VERSION bumped if any `*.formatted.spl` output changed
   - §6 no HTML sinks (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `Function`, string timers);
     all new input routes validated; all new outputs escaped for their own format
   - §7 size budget
   - §3 nothing copied from Splunk docs or searchbnf.conf
4. Suggest a Conventional Commit PR title.

Report as a short pass/fail list with file:line for each problem. Don't fix anything unless I ask.
