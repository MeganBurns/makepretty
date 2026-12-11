import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildInfo,
  CSP_POLICY,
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
