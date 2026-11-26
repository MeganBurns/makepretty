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
    name: 'spl-formatter:security-meta',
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
}

/** Replaces `%APP_VERSION%` and `%STYLE_VERSION%` in HTML (dev and build). Values are ours, never user input. */
export function replaceBuildInfo(html: string, info: BuildInfo): string {
  return html
    .replaceAll('%APP_VERSION%', info.appVersion)
    .replaceAll('%STYLE_VERSION%', String(info.styleVersion));
}

export function buildInfo(info: BuildInfo): Plugin {
  return {
    name: 'spl-formatter:build-info',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => replaceBuildInfo(html, info),
    },
  };
}
