Run an independent security review of this repository.

Use a subagent that has NOT seen the implementation work in this session. Give it CLAUDE.md §6 and §13 as the
standard and ask it to review:

- every place outside input enters (editor, paste, drag-drop/file, share link, settings import, local storage)
- every place text is output (DOM, copy HTML/Markdown, SVG/PNG export, error messages, context-mode wrapping)
- the security policy and Trusted Types setup in the built `packages/web/dist/index.html`
- `.github/workflows/*` (permissions, pinned SHAs, untrusted `${{ }}` values in `run:`, triggers)
- dependencies (`npm ls --omit=dev`, `npm audit --omit=dev`)

Reporting rules (strict):
- Label every finding **proven** (with a reproducible payload/steps and the observed result) or **theoretical**.
- Never rate anything critical/high/confirmed unless it can be stated as "as an attacker I could [specific action],
  demonstrated by [specific evidence]".
- A missing control without demonstrated impact is informational.

Output a table: finding · proven/theoretical · evidence · suggested fix · file:line. Don't change any code.
