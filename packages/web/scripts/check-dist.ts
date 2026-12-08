// Post-build check of packages/web/dist (CLAUDE.md §6): every HTML file carries the exact security
// policy and referrer <meta> tags (Trusted Types required, allowing exactly the §6 policy names), has
// no inline scripts or event-handler attributes, and only references assets under the configured
// base path; and security.txt was generated from package.json.
// Also checks that core's compiled output (packages/core/dist, built by the root `tsc -b` just before
// this runs) contains nothing from the test-only packages/core/src/test-support/ folder. That covers
// the web bundle too: the app imports `@makepretty/core`, which resolves to packages/core/dist (only
// vite.config.ts itself reads core's source, for STYLE_VERSION). ESLint separately bans any shipped
// core file from importing test-support (eslint.core-bans.js, docs/adr/0008-parser-tree.md).
// Run by `npm run build`; exits 1 on any failure.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CSP_POLICY, REFERRER_POLICY, trustedTypesProblems } from '../build/html-plugins.ts';
import { SECURITY_TXT_PATH, securityTxtContent } from '../build/security-txt.ts';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const base = (process.env.BASE_PATH ?? '') + '/';

const htmlFiles = readdirSync(dist, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.html'))
  .map((f) => join(dist, f));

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

  const referrer = metas.filter((t) => attr(t, 'name') === 'referrer');
  if (referrer.length !== 1 || attr(referrer[0] ?? '', 'content') !== REFERRER_POLICY)
    fail(`expected exactly one <meta name="referrer" content="${REFERRER_POLICY}">`);

  for (const tag of tags) {
    if (/^<script\b/i.test(tag) && attr(tag, 'src') === undefined) fail(`inline script: ${tag}`);
    if (/\son[a-z]+\s*=/i.test(tag)) fail(`event-handler attribute: ${tag}`);
    if (/javascript:/i.test(tag)) fail(`javascript: URL: ${tag}`);
    for (const a of ['src', 'href']) {
      const url = attr(tag, a);
      if (url === undefined || /^(https?:)?\/\//i.test(url)) {
        if (url !== undefined) fail(`external URL (no outbound requests allowed): ${url}`);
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
