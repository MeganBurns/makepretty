import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { format } from '../../core/src/index.ts';
import {
  BROWSER_LINE,
  INDEXED_PAGES,
  pageName,
  parseSiteUrl,
  renderFooter,
  renderRobotsTxt,
  renderSite,
  renderSitemap,
  reportUrl,
  siteUrl,
} from './site-html.ts';

const SITE = 'https://example.test/app/';
const REPO = 'https://github.com/owner/repo';
const source = (file: string): string =>
  readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8');

describe('site URL', () => {
  it('comes from package.json "homepage"', () => {
    expect(siteUrl()).toMatch(/^https:\/\/.+\/$/);
  });

  it.each([undefined, '', 'http://x.test/', 'https://x.test', 'https://x.test/a', 'https://x/"/'])(
    'rejects %j',
    (homepage) => {
      expect(() => parseSiteUrl(homepage)).toThrow(/homepage/);
    },
  );

  it('CLAUDE.md §3: neither it nor the repo name mentions Splunk', () => {
    expect(siteUrl()).not.toMatch(/splunk/i);
  });
});

describe('robots.txt and sitemap.xml', () => {
  it('list every page under the site URL', () => {
    expect(renderRobotsTxt(SITE)).toContain('Sitemap: https://example.test/app/sitemap.xml');
    const sitemap = renderSitemap(SITE);
    expect([...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual(
      INDEXED_PAGES.map((page) => SITE + page),
    );
  });
});

describe('every page', () => {
  it.each(['index.html', 'about.html', 'privacy.html', 'style-guide.html', '404.html'])(
    '%s gets the shared head tags and footer',
    (file) => {
      const page = pageName(`/${file}`);
      const out = renderSite(source(file), page, SITE, REPO);
      expect(out).toContain('/manifest.webmanifest');
      expect(out).toContain('/assets/theme-init.js');
      expect(out).toContain('Not affiliated with or endorsed by Splunk LLC or Cisco.');
      expect(out).not.toContain('<!-- site:');
      expect(out).not.toContain('%REPO_URL%');
      const listed = INDEXED_PAGES.includes(page);
      expect(out.includes(`<link rel="canonical" href="${SITE}${page}" />`)).toBe(listed);
      expect(out.includes(`content="${SITE}og.png"`)).toBe(listed);
    },
  );

  it('offline (ADR 0015): only the theme script in the head, and page links go to the live site', () => {
    const out = renderSite(source('index.html'), '', SITE, REPO, true);
    expect(out).toContain('<script src="/assets/theme-init.js"></script>');
    for (const gone of ['rel="icon"', 'rel="manifest"', 'rel="canonical"', 'og:', '%BASE_URL%'])
      expect(out).not.toContain(gone);
    expect(out).toContain(`href="${SITE}about.html"`);
    expect(out).toContain(`href="${SITE}privacy.html"`);
    expect(out).toContain('Not affiliated with or endorsed by Splunk LLC or Cisco.');
  });

  it('refuses a page without the markers, or a listed page without a description', () => {
    expect(() => renderSite('<head></head>', 'x.html', SITE, REPO)).toThrow(/site:head/);
    const bare = '<title>x</title><!-- site:head --><!-- site:footer -->';
    expect(() => renderSite(bare, 'about.html', SITE, REPO)).toThrow(/description/);
  });
});

describe('footer', () => {
  it('opens links in a new tab on the formatter only', () => {
    expect(renderFooter('', REPO).match(/target="_blank" rel="noopener"/g)).toHaveLength(6);
    expect(renderFooter('about.html', REPO)).not.toContain('target=');
  });

  it('prefills the problem report with the version placeholders intact', () => {
    const body = new URL(reportUrl(REPO).replaceAll(/%[A-Z]+_VERSION%/g, '9')).searchParams.get(
      'body',
    );
    expect(body).toContain('Version: v9 · style v9 · dictionary 9');
    expect(body).toContain('This issue is public');
    // report-link.ts looks for this exact line.
    expect(body).toContain(BROWSER_LINE);
    expect(source('src/ui/report-link.ts')).toContain(`'${BROWSER_LINE}'`);
  });
});

describe('style guide examples', () => {
  const unescape = (text: string): string =>
    text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  const blocks = (kind: string): string[] =>
    [
      ...source('style-guide.html').matchAll(
        new RegExp(`<pre data-example="${kind}">\\n?([^<]*)</pre`, 'g'),
      ),
    ].map((m) => unescape(m[1]!));
  const before = blocks('before');
  const after = blocks('after');

  it('come in pairs', () => {
    expect(before).toHaveLength(4);
    expect(after).toHaveLength(before.length);
  });

  it.each(before.map((text, i) => [text, after[i]!]))('the formatter really gives: %s', (a, b) => {
    expect(format(a).text).toBe(b);
  });
});
