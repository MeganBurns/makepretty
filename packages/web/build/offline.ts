// The offline single file (CLAUDE.md §8, ADR 0015): one HTML file with every script and stylesheet
// inlined, so it works from file:// with no network. Inline scripts can't be allowed by
// `script-src 'self'`, so this file's security policy lists the SHA-256 hash of each inlined script
// instead, and nothing else may run. Pure functions: scripts/build-offline.ts writes the file and
// runs offlineProblems() on it; offline.test.ts covers both directions.
import { createHash } from 'node:crypto';
import {
  cspOrderProblems,
  parseCsp,
  REFERRER_POLICY,
  trustedTypesProblems,
} from './html-plugins.ts';
import { bannerFor, noticesProblems, OFFLINE_NOTICES_WHERE } from './notices.ts';

/** `'sha256-<base64>'` of the exact text between an inline element's tags (CSP3 hash source). */
export function sha256Source(text: string): string {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

/**
 * The offline file's policy. Differs from CSP_POLICY (html-plugins.ts) only where file:// demands it:
 * scripts by hash instead of 'self'; nothing to connect to, no manifest or worker. Styles stay
 * 'unsafe-inline': CodeMirror adds a <style> element at runtime, and a hash in style-src would turn
 * 'unsafe-inline' off (ADR 0003, ADR 0015).
 */
export function offlineCsp(scriptHashes: readonly string[]): string {
  if (scriptHashes.length === 0) throw new Error('offline: no inline scripts to allow');
  return (
    `default-src 'none'; script-src ${scriptHashes.join(' ')}; style-src 'unsafe-inline'; ` +
    "img-src data: blob:; font-src 'none'; connect-src 'none'; manifest-src 'none'; " +
    "worker-src 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; " +
    'trusted-types app-policy'
  );
}

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const STYLE_RE = /<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi;
const SOURCE_MAP_RE = /\n?\/[/*][#@] sourceMappingURL=[^\n]*/g;

const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1];

/**
 * Inline content must not be able to end its element early or switch the HTML parser into its
 * escaped-script states. Refuse rather than rewrite: changing bytes of shipped code is how bugs hide.
 */
function checkInlinable(kind: 'script' | 'style', path: string, text: string): string {
  const bad = kind === 'script' ? /<\/script|<!--/i : /<\/style|<!--/i;
  const found = bad.exec(text);
  if (found) throw new Error(`offline: ${path} contains "${found[0]}", which can't be inlined`);
  return text;
}

/**
 * The licence notices as an HTML comment (ADR 0015). Throws on text that would end or break the
 * comment early, or that offlineProblems() could mistake for markup.
 */
export function noticesComment(notices: string): string {
  const bad = /<!--|--!?>|<\/?(script|style)\b/i.exec(notices);
  if (bad || /^-?>/.test(notices))
    throw new Error(
      `offline: licence notices contain "${bad?.[0] ?? '>'}", which can't go in a comment`,
    );
  return `<!--\n${notices.trimEnd()}\n-->`;
}

/**
 * Replaces each `<script src>` and `<link rel="stylesheet">` with the file's contents (read with
 * `read`, given the path as written), drops `<link rel="modulepreload">`, then adds the security
 * policy (with the scripts' hashes) and referrer `<meta>` right after `<meta charset>`, followed by
 * the licence notices comment: after the policy, so it stays ahead of every resource, and after
 * `<meta charset>`, which must stay within the first 1024 bytes.
 */
export function inlineOffline(
  html: string,
  read: (path: string) => string,
  notices: string,
): string {
  const anchor = /<meta\s+charset=[^>]*>/i.exec(html);
  if (!anchor) throw new Error('offline: no <meta charset> to put the security policy after');
  const at = anchor.index + anchor[0].length;
  const head = html.slice(0, at);
  if (/<(script|link|style)\b/i.test(head))
    throw new Error('offline: <meta charset> must come before every script and stylesheet');

  // One pass over the original markup, so inlined code is never itself searched for tags.
  const hashes: string[] = [];
  const rest = html.slice(at).replace(/<script\b[^>]*>\s*<\/script\s*>|<link\b[^>]*>/gi, (tag) => {
    if (/^<script\b/i.test(tag)) {
      const src = attr(tag, 'src');
      if (src === undefined) throw new Error(`offline: empty inline script: ${tag}`);
      const code = checkInlinable('script', src, read(src).replace(SOURCE_MAP_RE, ''));
      hashes.push(sha256Source(code));
      const type = attr(tag, 'type') === 'module' ? ' type="module"' : '';
      return `<script${type}>${code}</script>`;
    }
    const rel = attr(tag, 'rel');
    if (rel === 'modulepreload') return '';
    if (rel !== 'stylesheet') throw new Error(`offline: unexpected link: ${tag}`);
    const href = attr(tag, 'href') ?? '';
    const css = checkInlinable('style', href, read(href).replace(SOURCE_MAP_RE, ''));
    return `<style>${css}</style>`;
  });
  const meta =
    `<meta http-equiv="Content-Security-Policy" content="${offlineCsp(hashes)}">\n` +
    `    <meta name="referrer" content="${REFERRER_POLICY}">`;
  return `${head}\n    ${meta}\n    ${noticesComment(notices)}${rest}`;
}

export interface OfflineExpectations {
  /** The live site (package.json "homepage"): links to its pages are allowed. */
  site: string;
  /** The repository URL: links to it are allowed. */
  repo: string;
  /** The app version the footer must show. */
  version: string;
  /** The licence notices (THIRD_PARTY_NOTICES.txt) the file must carry. */
  notices: string;
  /** Packages the notices must cover (default: the lockfile's runtime packages). */
  packages?: readonly string[];
}

/**
 * Everything wrong with an offline file. Hashes are recomputed from the file itself, so the check
 * holds whatever produced it. Run by scripts/build-offline.ts on every build.
 */
export function offlineProblems(html: string, expect: OfflineExpectations): string[] {
  const problems: string[] = [];
  // Licence notices (ADR 0015): one comment, after the policy and before anything loads.
  const comment = noticesComment(expect.notices);
  const commentAt = html.indexOf(comment);
  if (commentAt === -1) problems.push('licence notices comment missing or changed');
  else {
    if (
      commentAt < html.search(/<meta name="referrer"/) ||
      commentAt > html.search(/<(script|style)\b/i)
    )
      problems.push(
        'licence notices must follow the security <meta> tags and come before any script',
      );
    problems.push(...noticesProblems(expect.notices, expect.version, expect.packages));
  }
  if (html.search(/<meta\s+charset=/i) > 1000)
    problems.push('<meta charset> is not in the first 1024 bytes');
  // Comments go first (inlined code never contains "<!--"), so the notices text isn't read as tags.
  const page = html.replace(/<!--[\s\S]*?-->/g, '');
  const scripts = [...page.matchAll(SCRIPT_RE)];
  const styles = [...page.matchAll(STYLE_RE)];
  if (
    !scripts.some(
      (m) =>
        /type="module"/.test(m[1] ?? '') &&
        (m[2] ?? '').startsWith(`${bannerFor(OFFLINE_NOTICES_WHERE)}\n`),
    )
  )
    problems.push('the app script does not start with the licence banner');
  // Tag checks look at the markup only: the inlined code legitimately contains tag-like strings.
  const markup = page
    .replace(SCRIPT_RE, '<script$1></script>')
    .replace(STYLE_RE, '<style$1></style>');
  const tags = markup.match(/<[a-z][^>]*>/gi) ?? [];
  const metas = tags.filter((t) => /^<meta\b/i.test(t));

  const csp = metas.filter(
    (t) => attr(t, 'http-equiv')?.toLowerCase() === 'content-security-policy',
  );
  if (csp.length !== 1) problems.push(`expected 1 security-policy <meta>, found ${csp.length}`);
  else {
    const content = attr(csp[0] ?? '', 'content') ?? '';
    const hashes = scripts.map((m) => sha256Source(m[2] ?? ''));
    const listed = parseCsp(content).get('script-src') ?? [];
    for (const h of hashes)
      if (!listed.includes(h)) problems.push(`inline script ${h} is not in script-src`);
    for (const h of listed)
      if (!hashes.includes(h)) problems.push(`script-src allows ${h}, which matches no script`);
    if (/'unsafe-(inline|eval|hashes)'|'strict-dynamic'|\*/.test(listed.join(' ')))
      problems.push(`script-src must list hashes only (got ${listed.join(' ')})`);
    if (hashes.length > 0 && content !== offlineCsp(hashes))
      problems.push('security policy differs from offlineCsp() (ADR 0015)');
    problems.push(...trustedTypesProblems(content));
  }
  problems.push(...cspOrderProblems(markup));

  const referrer = metas.filter((t) => attr(t, 'name') === 'referrer');
  if (referrer.length !== 1 || attr(referrer[0] ?? '', 'content') !== REFERRER_POLICY)
    problems.push(`expected exactly one <meta name="referrer" content="${REFERRER_POLICY}">`);

  if (scripts.length === 0) problems.push('no inline scripts: the app would not run');
  for (const tag of tags) {
    if (/^<script\b/i.test(tag) && attr(tag, 'src') !== undefined)
      problems.push(`external script: ${tag}`);
    if (/^<link\b/i.test(tag)) problems.push(`<link> (the file must load nothing): ${tag}`);
    if (/\son[a-z]+\s*=/i.test(tag)) problems.push(`event-handler attribute: ${tag}`);
    if (/javascript:/i.test(tag)) problems.push(`javascript: URL: ${tag}`);
    for (const a of ['src', 'href', 'action', 'srcset', 'poster', 'data']) {
      const url = attr(tag, a);
      if (url === undefined || url.startsWith('#') || url.startsWith('data:')) continue;
      // The only other URLs: plain links to the live site's pages and to our repo (fetched on click only).
      const ours = [expect.site, `${expect.repo}/`].some((p) => url.startsWith(p));
      if (!/^<a\b/i.test(tag) || !(ours || url === expect.repo))
        problems.push(`URL outside the file (no outbound requests allowed): ${url}`);
    }
  }
  for (const m of styles)
    for (const u of (m[2] ?? '').matchAll(/url\(\s*['"]?([^'")]*)/gi))
      if (!(u[1] ?? '').startsWith('data:')) problems.push(`stylesheet loads ${u[1]}`);
  if (styles.some((m) => /@import/i.test(m[2] ?? ''))) problems.push('stylesheet uses @import');

  const leftover = /%[A-Z_]+%/.exec(markup);
  if (leftover) problems.push(`unreplaced placeholder ${leftover[0]}`);
  if (!markup.includes('Not affiliated with or endorsed by Splunk LLC or Cisco.'))
    problems.push('footer disclaimer missing (CLAUDE.md §3)');
  if (!markup.includes(`<p class="version">v${expect.version} · style v`))
    problems.push(`footer version stamp is not v${expect.version}`);
  return problems;
}
