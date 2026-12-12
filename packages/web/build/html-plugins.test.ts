import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildInfo,
  CSP_POLICY,
  cspOrderProblems,
  injectSecurityMeta,
  parseCsp,
  replaceBuildInfo,
  securityMeta,
  TRUSTED_TYPES_POLICY_NAMES,
  trustedTypesProblems,
} from './html-plugins.ts';

describe('securityMeta', () => {
  it('matches the policy in CLAUDE.md §6 exactly', () => {
    expect(CSP_POLICY).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types app-policy",
    );
  });

  it('only applies to production builds', () => {
    expect(securityMeta().apply).toBe('build');
  });

  it('inserts the literal tags right after <meta charset>', () => {
    const out = injectSecurityMeta(
      '<html><head>\n<meta charset="utf-8" />\n<title>x</title></head></html>',
    );
    expect(out).toContain(
      `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">`,
    );
    expect(out).toContain('<meta name="referrer" content="no-referrer">');
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<title>'));
  });

  it('falls back to the start of <head>', () => {
    expect(injectSecurityMeta('<head><title>x</title></head>')).toMatch(
      /^<head>\n {4}<meta http-equiv="Content-Security-Policy"/,
    );
  });

  it('refuses HTML without a <head>', () => {
    expect(() => injectSecurityMeta('<p>no head</p>')).toThrow(/no <head>/);
  });
});

describe('cspOrderProblems', () => {
  const page = (head: string): string =>
    `<!doctype html><html><head>${head}</head><body></body></html>`;
  const meta = injectSecurityMeta('<head><meta charset="utf-8"></head>').replace(
    /^<head>|<\/head>$/g,
    '',
  );

  it('accepts the policy and referrer before every resource', () => {
    expect(
      cspOrderProblems(
        page(`${meta}<link rel="stylesheet" href="/a.css"><script src="/a.js"></script>`),
      ),
    ).toEqual([]);
  });

  it('flags a script, stylesheet, preload or image that comes before the policy', () => {
    for (const early of [
      '<script type="module" src="/a.js"></script>',
      '<link rel="stylesheet" href="/a.css">',
      '<link rel="modulepreload" href="/b.js">',
      '<style>p{}</style>',
      '<img src="/x.png">',
    ]) {
      const problems = cspOrderProblems(page(`<meta charset="utf-8">${early}${meta}`));
      expect(problems, early).toHaveLength(2);
      expect(problems[0]).toMatch(/^security policy <meta> must come before/);
      expect(problems[1]).toMatch(/^referrer <meta> must come before/);
    }
  });

  it('flags a missing policy, but ignores rel=canonical (it fetches nothing)', () => {
    expect(cspOrderProblems(page('<script src="/a.js"></script>'))).toHaveLength(2);
    expect(cspOrderProblems(page(`<link rel="canonical" href="https://x/">${meta}`))).toEqual([]);
    expect(cspOrderProblems(page('<title>no resources</title>'))).toEqual([]);
  });

  it('passes on every built-page entry once the plugin has run', () => {
    for (const f of ['index.html', 'about.html', 'privacy.html', 'style-guide.html', '404.html']) {
      const html = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(cspOrderProblems(injectSecurityMeta(html)), f).toEqual([]);
    }
  });
});

describe('Trusted Types directives (CLAUDE.md §6)', () => {
  // The policy block in CLAUDE.md §6 is the source of truth: editing it or CSP_POLICY alone fails here.
  const claudeMd = readFileSync(new URL('../../../CLAUDE.md', import.meta.url), 'utf8');
  const documented = /```\n(default-src[^`]*)\n```/.exec(claudeMd)?.[1]?.replace(/\s+/g, ' ');

  it('CSP_POLICY matches the policy block in CLAUDE.md §6', () => {
    expect(documented).toBe(CSP_POLICY);
  });

  it('CLAUDE.md §6 allows exactly TRUSTED_TYPES_POLICY_NAMES', () => {
    expect(parseCsp(documented ?? '').get('trusted-types')).toEqual([
      ...TRUSTED_TYPES_POLICY_NAMES,
    ]);
    expect(TRUSTED_TYPES_POLICY_NAMES).toEqual(['app-policy']);
  });

  it('accepts the shipped policy', () => {
    expect(trustedTypesProblems(CSP_POLICY)).toEqual([]);
  });

  const drift: [string, string][] = [
    [
      'an extra policy name',
      CSP_POLICY.replace('trusted-types app-policy', 'trusted-types app-policy evil'),
    ],
    ['a wildcard', CSP_POLICY.replace('trusted-types app-policy', 'trusted-types *')],
    [
      "'allow-duplicates'",
      CSP_POLICY.replace('trusted-types app-policy', "trusted-types app-policy 'allow-duplicates'"),
    ],
    ["'none'", CSP_POLICY.replace('trusted-types app-policy', "trusted-types 'none'")],
    ['a renamed policy', CSP_POLICY.replace('trusted-types app-policy', 'trusted-types other')],
    ['no trusted-types directive', CSP_POLICY.replace('; trusted-types app-policy', '')],
    [
      'no require-trusted-types-for',
      CSP_POLICY.replace("require-trusted-types-for 'script'; ", ''),
    ],
  ];
  for (const [what, policy] of drift) {
    it(`rejects ${what}`, () => {
      expect(policy).not.toBe(CSP_POLICY);
      expect(trustedTypesProblems(policy)).not.toEqual([]);
    });
  }

  it('parses directive names case-insensitively', () => {
    expect(parseCsp("Trusted-Types  a b ; SCRIPT-SRC 'self';").get('trusted-types')).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('buildInfo', () => {
  it('replaces every version placeholder', () => {
    expect(
      replaceBuildInfo(
        'v%APP_VERSION% · style v%STYLE_VERSION% · %DICTIONARY_VERSION% · v%APP_VERSION%',
        {
          appVersion: '1.2.3',
          styleVersion: 4,
          dictionaryVersion: '2026-12',
        },
      ),
    ).toBe('v1.2.3 · style v4 · 2026-12 · v1.2.3');
  });

  it('runs in dev and build', () => {
    expect(
      buildInfo({ appVersion: '0', styleVersion: 1, dictionaryVersion: '2026-12' }).apply,
    ).toBeUndefined();
  });
});
