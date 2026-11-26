import { describe, expect, it } from 'vitest';
import {
  buildInfo,
  CSP_POLICY,
  injectSecurityMeta,
  replaceBuildInfo,
  securityMeta,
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

describe('buildInfo', () => {
  it('replaces every version placeholder', () => {
    expect(
      replaceBuildInfo('v%APP_VERSION% · style v%STYLE_VERSION% · v%APP_VERSION%', {
        appVersion: '1.2.3',
        styleVersion: 4,
      }),
    ).toBe('v1.2.3 · style v4 · v1.2.3');
  });

  it('runs in dev and build', () => {
    expect(buildInfo({ appVersion: '0', styleVersion: 1 }).apply).toBeUndefined();
  });
});
