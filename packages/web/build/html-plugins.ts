import type { Plugin } from 'vite';

/**
 * The production security policy, exactly as written in CLAUDE.md §6. Single source of truth:
 * the injecting plugin and scripts/check-dist.ts both use this constant.
 */
export const CSP_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; " +
  "form-action 'none'; require-trusted-types-for 'script'; trusted-types app-policy";

export const REFERRER_POLICY = 'no-referrer';

/**
 * The only Trusted Types policy names the security policy may allow (CLAUDE.md §6). The policy
 * itself (`packages/web/src/trusted-types.ts`) lands with the service worker (playbook 4.4, SEC-1).
 */
export const TRUSTED_TYPES_POLICY_NAMES: readonly string[] = ['app-policy'];

/** Splits a security policy into directive name (lowercased) → its values. */
export function parseCsp(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) directives.set(name.toLowerCase(), values);
  }
  return directives;
}

/**
 * Problems with a policy's Trusted Types directives: it must require Trusted Types for scripts and
 * allow exactly TRUSTED_TYPES_POLICY_NAMES (no extra names, `*`, `'allow-duplicates'` or `'none'`).
 */
export function trustedTypesProblems(policy: string): string[] {
  const csp = parseCsp(policy);
  const problems: string[] = [];
  const required = csp.get('require-trusted-types-for');
  if (required?.join(' ') !== "'script'")
    problems.push(
      `require-trusted-types-for must be exactly 'script' (got ${required?.join(' ')})`,
    );
  const names = csp.get('trusted-types');
  const expected = [...TRUSTED_TYPES_POLICY_NAMES].sort();
  if (names === undefined) problems.push('trusted-types directive missing');
  else if ([...names].sort().join(' ') !== expected.join(' '))
    problems.push(`trusted-types must list exactly ${expected.join(' ')} (got ${names.join(' ')})`);
  return problems;
}

/** The two `<meta>` tags, written out literally (Vite's tag injection would escape `'` as `&#39;`). */
export const SECURITY_META_TAGS =
  `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">\n` +
  `    <meta name="referrer" content="${REFERRER_POLICY}">`;

/**
 * Inserts the security tags right after `<meta charset>` (or at the start of `<head>`), so they come
 * before anything that loads. Throws if neither exists: a build must never ship without the policy.
 */
export function injectSecurityMeta(html: string): string {
  if (CSP_POLICY.includes('"')) throw new Error('security policy must not contain a double quote');
  const anchor = /<meta\s+charset=[^>]*>/i.exec(html) ?? /<head[^>]*>/i.exec(html);
  if (!anchor) throw new Error('security-meta: no <head> found in HTML entry');
  const at = anchor.index + anchor[0].length;
  return `${html.slice(0, at)}\n    ${SECURITY_META_TAGS}${html.slice(at)}`;
}

/**
 * Injects the security policy and referrer `<meta>` tags into every HTML entry.
 * Production builds only: the dev server needs inline scripts for hot reload.
 */
export function securityMeta(): Plugin {
  return {
    name: 'makepretty:security-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: injectSecurityMeta,
    },
  };
}

export interface BuildInfo {
  appVersion: string;
  styleVersion: number;
  dictionaryVersion: string;
}

/** Replaces the version placeholders in HTML (dev and build). Values are ours, never user input. */
export function replaceBuildInfo(html: string, info: BuildInfo): string {
  return html
    .replaceAll('%APP_VERSION%', info.appVersion)
    .replaceAll('%STYLE_VERSION%', String(info.styleVersion))
    .replaceAll('%DICTIONARY_VERSION%', info.dictionaryVersion);
}

export function buildInfo(info: BuildInfo): Plugin {
  return {
    name: 'makepretty:build-info',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => replaceBuildInfo(html, info),
    },
  };
}
