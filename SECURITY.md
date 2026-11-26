# Security policy

## Supported versions

Only the version currently deployed from `main` is supported.

## Reporting a vulnerability

Please report privately through GitHub:
<https://github.com/MeganBurns/SplunkFormatter/security/advisories/new>

Don't open a public issue for security problems. This is a volunteer project, so responses are best effort;
we aim to acknowledge reports within a week.

## In scope

- Script injection (XSS) through any input: typing, paste, file open, share links, imported settings.
- Bypassing the Content Security Policy or Trusted Types policy.
- Any way query text leaves the browser (network requests, logs, error reports).
- The formatter silently changing a query's meaning.
- Supply-chain issues in our dependencies or build pipeline.

## Out of scope

- Controls GitHub Pages can't provide: `frame-ancestors`, CSP violation reporting, HSTS headers.
  See [ADR 0003](docs/adr/0003-csp-tradeoffs.md).
- Issues that need an already-compromised browser or device.

## How we describe findings

Each finding is labelled **proven** (demonstrated, with evidence) or **theoretical** (plausible, not demonstrated).
We only call something high severity when we can say "an attacker could [specific action], shown by [evidence]".
