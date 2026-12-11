// `npm run lhci`: Lighthouse (mobile) against the built site, failing below the budgets in
// CLAUDE.md §7. Uses the `lighthouse` package alone, not @lhci/cli (ADR 0014). Nothing is uploaded:
// the reports land in .lighthouseci/ (gitignored).
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';

const BUDGETS = { performance: 95, accessibility: 100, 'best-practices': 95, seo: 95 };
// 404.html is left out: it is `noindex` on purpose, which the SEO score counts against it.
const PAGES = ['index.html', 'about.html', 'privacy.html', 'style-guide.html'];
const RUNS = 3;

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const dist = path('../packages/web/dist');
const reports = path('../.lighthouseci');
if (!existsSync(join(dist, 'index.html'))) {
  throw new Error('packages/web/dist is missing: run `npm run build` before `npm run lhci`.');
}
rmSync(reports, { recursive: true, force: true });
mkdirSync(reports);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

// A stand-in for GitHub Pages: gzip for text, cached for 10 minutes. (`vite preview` sends neither,
// so its scores would be unfairly low.)
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname);
  const file = normalize(join(dist, name));
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  const body = readFileSync(file);
  const gzip = extname(file) !== '.png';
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'max-age=600',
    ...(gzip ? { 'content-encoding': 'gzip' } : {}),
  });
  res.end(gzip ? gzipSync(body) : body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

// Chrome takes its debugging port on the command line, so find a free one first.
const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
const debugPort = await freePort();

// CI's plain runner has Chrome but not Playwright's browsers; dev containers the other way round.
const systemChrome = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find((p) =>
  existsSync(p),
);
const executablePath = process.env.CHROME_PATH ?? systemChrome;
const chrome = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  args: [`--remote-debugging-port=${debugPort}`],
});

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
let failed = false;
try {
  for (const page of PAGES) {
    const scores = Object.fromEntries(Object.keys(BUDGETS).map((id) => [id, []]));
    const problems = new Map();
    for (let run = 1; run <= RUNS; run++) {
      const result = await lighthouse(
        `http://127.0.0.1:${port}/${page === 'index.html' ? '' : page}`,
        {
          port: debugPort,
          output: 'html',
          logLevel: 'error',
          onlyCategories: Object.keys(BUDGETS),
        },
      );
      if (!result || result.lhr.runtimeError) {
        throw new Error(
          `${page}: ${result?.lhr.runtimeError?.message ?? 'Lighthouse gave no result'}`,
        );
      }
      writeFileSync(join(reports, `${page}-${run}.html`), result.report);
      for (const id of Object.keys(BUDGETS)) {
        const category = result.lhr.categories[id];
        scores[id].push(Math.round((category.score ?? 0) * 100));
        for (const { id: audit, weight } of category.auditRefs) {
          const { score, title } = result.lhr.audits[audit];
          if (weight > 0 && score !== null && score < 0.9) problems.set(audit, `${id}: ${title}`);
        }
      }
    }
    const misses = Object.entries(BUDGETS).filter(([id, min]) => median(scores[id]) < min);
    const summary = Object.keys(BUDGETS).map((id) => `${id} ${median(scores[id])}`);
    console.log(`${misses.length > 0 ? 'FAIL' : 'ok  '} ${page}: ${summary.join(', ')}`);
    if (misses.length > 0) {
      failed = true;
      for (const [id, min] of misses)
        console.log(`     ${id}: ${scores[id].join(', ')} (needs ${min})`);
      for (const problem of problems.values()) console.log(`     - ${problem}`);
    }
  }
} finally {
  await chrome.close();
  server.close();
}
if (failed) {
  console.error('Lighthouse is below budget (CLAUDE.md §7). Full reports: .lighthouseci/');
  process.exit(1);
}
