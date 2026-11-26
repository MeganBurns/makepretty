Check the current branch against CLAUDE.md before I open a PR.

1. Run `git diff main...HEAD --stat`, then read the full diff.
2. Run `npm run verify` and report the result.
3. Check against CLAUDE.md:
   - §4 architectural rules (core has no DOM imports; one lexer; no unapproved runtime deps)
   - §5 safety invariants still tested; STYLE_VERSION bumped if any `*.formatted.spl` output changed
   - §6 no HTML sinks (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `Function`, string timers);
     all new input routes validated; all new outputs escaped for their own format
   - §7 size budget
   - §3 nothing copied from Splunk docs or searchbnf.conf
4. Suggest a Conventional Commit PR title.

Report as a short pass/fail list with file:line for each problem. Don't fix anything unless I ask.
