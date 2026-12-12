// Second step of `npm run build:offline` (CLAUDE.md §8, ADR 0015). `vite build --mode offline` has
// written the formatter to dist-offline/.vite/ (one script, one stylesheet, the theme script); this
// inlines them into dist-offline/makepretty.html with a security policy listing the inlined scripts'
// hashes, deletes .vite/, then checks the result with offlineProblems(). Exits 1 on any failure.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOTICES_FILE } from '../build/notices.ts';
import { inlineOffline, offlineProblems } from '../build/offline.ts';
import { repoUrl } from '../build/security-txt.ts';
import { siteUrl } from '../build/site-html.ts';

const out = fileURLToPath(new URL('../dist-offline', import.meta.url));
const staging = join(out, '.vite');
const target = join(out, 'makepretty.html');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const read = (path: string): string => {
  const file = normalize(join(staging, path));
  if (relative(staging, file).startsWith('..'))
    throw new Error(`offline: ${path} is outside .vite/`);
  return readFileSync(file, 'utf8');
};

// Written by the third-party-notices plugin (ADR 0015); read before .vite/ is deleted.
const notices = read(NOTICES_FILE);
const html = inlineOffline(readFileSync(join(staging, 'index.html'), 'utf8'), read, notices);
rmSync(staging, { recursive: true, force: true });
writeFileSync(target, html);

const problems = offlineProblems(readFileSync(target, 'utf8'), {
  site: siteUrl(),
  repo: repoUrl(),
  version: pkg.version,
  notices,
});
const files = readdirSync(out);
if (files.join() !== 'makepretty.html')
  problems.push(`dist-offline holds more than makepretty.html: ${files.join(', ')}`);

if (problems.length > 0) {
  console.error(`build-offline: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `build-offline: ${relative(process.cwd(), target)} OK (${Math.round(html.length / 1024)} KB)`,
);
