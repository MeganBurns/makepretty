import type { Plugin } from 'vite';
import { repoUrl, rootPackageJson } from './security-txt.ts';

/**
 * The parts every HTML page shares (head tags, footer), plus robots.txt and sitemap.xml. Pages mark
 * where they go with `<!-- site:head -->` and `<!-- site:footer -->`. All values are ours, fixed at
 * build time; nothing here ever sees user input.
 */

/** Pages search engines should list, relative to the site URL ('' is the formatter itself). */
export const INDEXED_PAGES: readonly string[] = [
  '',
  'about.html',
  'privacy.html',
  'style-guide.html',
];

/** The report form asks for this line; report-link.ts fills it in where JavaScript runs. */
export const BROWSER_LINE = 'Browser: (please fill in)';

/** The public URL is written in one place: the root package.json "homepage" field. */
export function parseSiteUrl(homepage: unknown): string {
  if (typeof homepage !== 'string' || !/^https:\/\/[\w.-]+\/(?:[\w.-]+\/)*$/.test(homepage))
    throw new Error(
      `package.json "homepage" must be an https:// URL ending in "/", got: ${String(homepage)}`,
    );
  return homepage;
}

export function siteUrl(): string {
  return parseSiteUrl(rootPackageJson().homepage);
}

export function renderRobotsTxt(site: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`;
}

export function renderSitemap(site: string): string {
  const urls = INDEXED_PAGES.map((page) => `  <url><loc>${site}${page}</loc></url>\n`).join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}</urlset>\n`
  );
}

/** `/about.html` → `about.html`; `/index.html` → ``. */
export function pageName(path: string): string {
  return path.replace(/^\/+/, '').replace(/^index\.html$/, '');
}

/**
 * Head tags. `/…` URLs get the base path from Vite. Canonical and social tags: listed pages only.
 * The offline single file (ADR 0015) gets only the theme script, which build-offline.ts inlines:
 * icons, the manifest and canonical/social tags would all point at files that aren't there.
 */
export function renderHead(html: string, page: string, site: string, offline = false): string {
  // Blocking on purpose: applies a saved theme before the first paint (ADR 0013).
  const themeInit = '<script src="/assets/theme-init.js"></script>';
  if (offline) return themeInit;
  const tags = [
    '<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/manifest.webmanifest" />',
    themeInit,
  ];
  if (INDEXED_PAGES.includes(page)) {
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]?.trim();
    const description = /<meta\s+name="description"\s+content="([^"]*)"/.exec(html)?.[1]?.trim();
    if (!title || !description)
      throw new Error(`site-html: ${page || 'index.html'} needs a <title> and a description`);
    tags.push(
      `<link rel="canonical" href="${site}${page}" />`,
      '<meta property="og:type" content="website" />',
      '<meta property="og:site_name" content="makepretty" />',
      `<meta property="og:title" content="${title}" />`,
      `<meta property="og:description" content="${description}" />`,
      `<meta property="og:url" content="${site}${page}" />`,
      `<meta property="og:image" content="${site}og.png" />`,
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta property="og:image:alt" content="makepretty: format and highlight Splunk® SPL searches" />',
      '<meta name="twitter:card" content="summary_large_image" />',
    );
  }
  return tags.join('\n    ');
}

/** A new-issue link with the version filled in. Never the query. */
export function reportUrl(repo: string): string {
  const body = [
    'What happened?',
    '',
    '',
    'What did you expect?',
    '',
    '',
    "This issue is public: please don't paste searches that contain anything confidential.",
    '',
    '---',
    'Version: v%APP_VERSION% · style v%STYLE_VERSION% · dictionary %DICTIONARY_VERSION%',
    BROWSER_LINE,
  ].join('\n');
  // Encode around the version placeholders, which replaceBuildInfo fills in later.
  const encoded = body
    .split(/(%[A-Z_]+%)/)
    .map((part) => (/^%[A-Z_]+%$/.test(part) ? part : encodeURIComponent(part)))
    .join('');
  return `${repo}/issues/new?title=${encodeURIComponent('Problem: ')}&body=${encoded}`;
}

export function renderFooter(page: string, repo: string): string {
  // The formatter has no autosave: leaving it in the same tab could lose the search.
  const newTab = page === '';
  const extra = newTab ? ' target="_blank" rel="noopener"' : '';
  const links: [string, string, string?][] = [
    ['%BASE_URL%about.html', 'About'],
    ['%BASE_URL%privacy.html', 'Privacy'],
    ['%BASE_URL%style-guide.html', 'Style guide'],
    [`${repo}/releases`, 'Changelog'],
    [reportUrl(repo).replaceAll('&', '&amp;'), 'Report a problem', 'report-link'],
    [`${repo}/blob/main/SECURITY.md`, 'Security'],
  ];
  const items = links.map(
    ([href, label, id]) =>
      `          <li><a${id ? ` id="${id}"` : ''} href="${href}"${extra}>${label}</a></li>`,
  );
  return `<footer>
      <nav aria-label="Site">
        <ul class="footer-links">
${items.join('\n')}
        </ul>
      </nav>
${newTab ? '      <p>Links open in a new tab, so your search stays here.</p>\n' : ''}      <p>
        Not affiliated with or endorsed by Splunk LLC or Cisco. Splunk is a trademark or registered
        trademark of Splunk LLC in the United States and other countries.
      </p>
      <p class="version">v%APP_VERSION% · style v%STYLE_VERSION% · dictionary %DICTIONARY_VERSION%</p>
    </footer>`;
}

/**
 * Fills in both markers and `%REPO_URL%`. Throws if a page lacks either, so no page ships without the
 * disclaimer. `offline`: the offline single file (ADR 0015) sits alone on disk, so links to the other
 * pages (`%BASE_URL%…`) go to the live site instead: plain links, nothing is fetched until clicked.
 */
export function renderSite(
  html: string,
  page: string,
  site: string,
  repo: string,
  offline = false,
): string {
  for (const marker of ['<!-- site:head -->', '<!-- site:footer -->'])
    if (html.split(marker).length !== 2)
      throw new Error(`site-html: ${page || 'index.html'} needs exactly one ${marker}`);
  const out = html
    .replace('<!-- site:head -->', () => renderHead(html, page, site, offline))
    .replace('<!-- site:footer -->', () => renderFooter(page, repo))
    .replaceAll('%REPO_URL%', repo);
  return offline ? out.replaceAll('%BASE_URL%', site) : out;
}

/**
 * List before buildInfo(), which fills in the version placeholders this leaves. `offline`: the
 * offline single-file build (ADR 0015), which has no robots.txt or sitemap.xml.
 */
export function siteHtml({ offline = false }: { offline?: boolean } = {}): Plugin {
  const site = siteUrl();
  const repo = repoUrl();
  return {
    name: 'makepretty:site-html',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, ctx) => renderSite(html, pageName(ctx.path), site, repo, offline),
    },
    generateBundle() {
      if (offline) return;
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: renderRobotsTxt(site) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: renderSitemap(site) });
    },
  };
}
