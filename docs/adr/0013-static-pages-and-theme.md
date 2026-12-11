# 0013. Static pages, and a theme script that runs before the first paint

Status: Accepted · Date: 2026-12-11

## Context

Launch needs About, Privacy and Style guide pages that can be read without JavaScript. CLAUDE.md §4 said
"single page". Launch also needs a saved light/dark choice, and the bundle runs too late to apply one: the
page would flash the system theme first. The usual fix, an inline script, is banned by the security policy.

## Decision

- "Single page" is about the **app**: no router, no redirects, state after the `#`. The three pages are
  plain HTML files and Vite entries, so they get the same security policy and `check-dist` checks.
- `build/site-html.ts` writes the head tags and footer on every page, so the disclaimer and version can't
  drift. It throws if a page lacks the markers.
- The public URL is written once, in the root `package.json` `"homepage"`. Canonical links, social tags,
  `robots.txt` and `sitemap.xml` come from it.
- The Style guide page is a hand-written summary of `docs/style-guide.md`, not rendered from it: that avoids
  a Markdown dependency. A test runs its examples through `format()`.
- `public/assets/theme-init.js` is a small blocking script that reads the saved theme and sets `data-theme`.
  It isn't bundled, so `theme-init.test.ts` checks it agrees with `settings.ts`.
- Colours use CSS `light-dark()`, so each is written once. `cssTarget` names the first browsers that have
  it (all from 2024 or earlier), or the minifier would rewrite it.
- The theme never goes into share links, and changing it never saves a link's other settings.

## Consequences

- `theme-init.js` has no content hash, so a change can take 10 minutes to reach people (Pages caching).
  The service worker (playbook 4.4) must include it.
- Footer links on the formatter open in a new tab: there is no autosave, so leaving could lose the search.
- On `<owner>.github.io/<repo>/`, crawlers don't read our `robots.txt` (only the one at the domain root).
  It starts to matter with a custom domain.
