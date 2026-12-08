# 0003. Security policy trade-offs

Status: Accepted · Date: 2026-11-25

## Context

GitHub Pages doesn't let us set response headers, so the Content Security Policy must be a `<meta>` tag.
CodeMirror inserts its styles at runtime.

## Decision

- Inject the policy from CLAUDE.md §6 as a `<meta>` tag in production builds, plus `<meta name="referrer" content="no-referrer">`.
- Allow `style-src 'unsafe-inline'` so CodeMirror's runtime styles work. Scripts stay `'self'` only.
- Require Trusted Types with one policy, `app-policy`: `createHTML` and `createScript` throw; `createScriptURL` allows only
  the exact service worker URL (base-path aware).
- Accept what a `<meta>` policy can't do: `frame-ancestors`, violation reports, HSTS. The site has no logins and no
  state-changing actions; HTTPS is enforced in the Pages settings.

## Consequences

- Inline styles are possible for an attacker who already has HTML injection; we rely on never inserting HTML.
- Top-level navigation isn't blocked by the policy, so runtime dependency updates get a code-diff review.
- CodeMirror runs with no Trusted Types violations (proven by `e2e/trusted-types.spec.ts`). Open until playbook 4.4:
  confirm vite-plugin-pwa does too, and register `app-policy` then (audit SEC-1); record any fix in a new ADR.
  Loosening the policy also needs an ADR.
