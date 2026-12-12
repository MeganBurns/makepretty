// Post-build check of packages/web/dist (CLAUDE.md §6): every HTML file carries the exact security
// policy and referrer <meta> tags (Trusted Types required, allowing exactly the §6 policy names) before
// anything that loads, has
// the footer disclaimer and version stamp, no inline scripts or event-handler attributes, loads nothing from elsewhere
// and only references assets under the configured base path; licence notices are published and every bundled script points to them; icons, robots.txt and sitemap.xml exist; and security.txt was generated from package.json.
// Also checks that core's compiled output (packages/core/dist, built by the root `tsc -b` just before
// this runs) contains nothing from the test-only packages/core/src/test-support/ folder. That covers
// the web bundle too: the app imports `@makepretty/core`, which resolves to packages/core/dist (only
// vite.config.ts itself reads core's source, for STYLE_VERSION). ESLint separately bans any shipped
// core file from importing test-support (eslint.core-bans.js, docs/adr/0008-parser-tree.md).
// Run by `npm run build`; exits 1 on any failure.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CSP_POLICY,
  cspOrderProblems,
  REFERRER_POLICY,
  trustedTypesProblems,
} from '../build/html-plugins.ts';
import { bannerFor, NOTICES_FILE, noticesProblems } from '../build/notices.ts';
import { repoUrl, SECURITY_TXT_PATH, securityTxtContent } from '../build/security-txt.ts';
import { INDEXED_PAGES, renderRobotsTxt, renderSitemap, siteUrl } from '../build/site-html.ts';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const base = (process.env.BASE_PATH ?? '') + '/';
const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  version: string;
};

const htmlFiles = readdirSync(dist, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.html'))
  .map((f) => join(dist, f));

const repo = repoUrl();
const site = siteUrl();

const problems: string[] = [];
const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1];

for (const file of htmlFiles) {
  const name = relative(dist, file);
  const html = readFileSync(file, 'utf8');
  const fail = (msg: string): void => {
    problems.push(`${name}: ${msg}`);
  };
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  const metas = tags.filter((t) => /^<meta\b/i.test(t));

  const csp = metas.filter(
    (t) => attr(t, 'http-equiv')?.toLowerCase() === 'content-security-policy',
  );
  if (csp.length !== 1) fail(`expected 1 security-policy <meta>, found ${csp.length}`);
  else {
    const content = attr(csp[0] ?? '', 'content') ?? '';
    if (content !== CSP_POLICY) fail('security policy differs from CLAUDE.md §6');
    for (const p of trustedTypesProblems(content)) fail(p);
  }

  for (const p of cspOrderProblems(html)) fail(p);

  const referrer = metas.filter((t) => attr(t, 'name') === 'referrer');
  if (referrer.length !== 1 || attr(referrer[0] ?? '', 'content') !== REFERRER_POLICY)
    fail(`expected exactly one <meta name="referrer" content="${REFERRER_POLICY}">`);

  if (!html.includes('Not affiliated with or endorsed by Splunk LLC or Cisco.'))
    fail('footer disclaimer missing (CLAUDE.md §3)');
  // The footer stamp (CLAUDE.md §10) shows the web package's version.
  if (!html.includes(`<p class="version">v${version} · style v`))
    fail(`footer version stamp is not v${version}`);

  for (const tag of tags) {
    if (/^<script\b/i.test(tag) && attr(tag, 'src') === undefined) fail(`inline script: ${tag}`);
    if (/\son[a-z]+\s*=/i.test(tag)) fail(`event-handler attribute: ${tag}`);
    if (/javascript:/i.test(tag)) fail(`javascript: URL: ${tag}`);
    for (const a of ['src', 'href']) {
      const url = attr(tag, a);
      if (url === undefined) continue;
      if (/^(https?:)?\/\//i.test(url)) {
        // Nothing may load from elsewhere. The only external URLs: links to our repo, and the
        // page's own canonical address (which browsers don't fetch).
        const link = /^<a\b/i.test(tag) && (url === repo || url.startsWith(`${repo}/`));
        const canonical =
          /^<link\b/i.test(tag) &&
          attr(tag, 'rel') === 'canonical' &&
          url === `${site}${name === 'index.html' ? '' : name}`;
        if (!link && !canonical) fail(`external URL (no outbound requests allowed): ${url}`);
        continue;
      }
      if (/^<(script|link)\b/i.test(tag) && !url.startsWith(base))
        fail(`asset ${url} is not under base path ${base}`);
    }
  }
}

if (htmlFiles.length === 0) problems.push('no HTML files found in dist/');

// security.txt must exist and name the repo from package.json "repository" (the only place it is written).
const securityTxtFile = join(dist, SECURITY_TXT_PATH);
if (!existsSync(securityTxtFile)) problems.push(`${SECURITY_TXT_PATH} missing`);
else if (readFileSync(securityTxtFile, 'utf8') !== securityTxtContent())
  problems.push(`${SECURITY_TXT_PATH} does not match the template + package.json "repository"`);

for (const page of INDEXED_PAGES)
  if (!existsSync(join(dist, page || 'index.html'))) problems.push(`${page} missing`);
for (const [file, expected] of [
  ['robots.txt', renderRobotsTxt(site)],
  ['sitemap.xml', renderSitemap(site)],
] as const)
  if (!existsSync(join(dist, file)) || readFileSync(join(dist, file), 'utf8') !== expected)
    problems.push(`${file} missing or not generated from package.json "homepage"`);

// Icons, social image and theme script (packages/web/public): a wrong name would only be a 404.
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8')) as {
  icons: { src: string }[];
};
for (const file of [
  'favicon.svg',
  'favicon-32.png',
  'apple-touch-icon.png',
  'og.png',
  'assets/theme-init.js',
  ...manifest.icons.map((icon) => icon.src),
])
  if (!existsSync(join(dist, file))) problems.push(`${file} missing`);

// Licence notices (ADR 0015): THIRD_PARTY_NOTICES.txt covers every runtime package in the lockfile,
// and every bundled script (all of assets/ but our own theme-init.js) starts with the banner.
const noticesFile = join(dist, NOTICES_FILE);
if (!existsSync(noticesFile)) problems.push(`${NOTICES_FILE} missing`);
else
  for (const p of noticesProblems(readFileSync(noticesFile, 'utf8'), version))
    problems.push(`${NOTICES_FILE}: ${p}`);
const banner = bannerFor(`${base}${NOTICES_FILE}`);
const scripts = readdirSync(join(dist, 'assets')).filter(
  (f) => f.endsWith('.js') && f !== 'theme-init.js',
);
if (scripts.length === 0) problems.push('no bundled scripts in assets/');
for (const f of scripts)
  if (!readFileSync(join(dist, 'assets', f), 'utf8').startsWith(`${banner}\n`))
    problems.push(`assets/${f} does not start with the licence banner`);

// core's tsc output must never contain test-only code (packages/core/tsconfig.json excludes it).
const coreDist = fileURLToPath(new URL('../../core/dist', import.meta.url));
if (!existsSync(coreDist))
  problems.push('packages/core/dist missing (root build runs tsc -b first)');
else
  for (const f of readdirSync(coreDist, { recursive: true, encoding: 'utf8' }))
    if (f.includes('test-support'))
      problems.push(`packages/core/dist/${f}: test-only code in build`);

if (problems.length > 0) {
  console.error(`check-dist: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-dist: ${htmlFiles.length} HTML file(s) OK (base ${base})`);
