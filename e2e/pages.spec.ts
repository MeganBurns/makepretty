// Step 3.5 (CLAUDE.md §7, §10): the static pages, footer links, search-engine and social tags, icons.
import { expect, test } from './fixtures.ts';

const PAGES = [
  ['./about.html', 'About'],
  ['./privacy.html', 'Privacy'],
  ['./style-guide.html', 'Style guide'],
] as const;

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const [path, heading] of PAGES) {
    test(`${path} can be read`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.locator('footer')).toContainText(
        /v\d+\.\d+\.\d+ · style v\d+ · dictionary \d{4}-\d{2}/,
      );
    });
  }

  test('the how-to and questions can be read on the main page', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Questions' })).toBeVisible();
  });
});

for (const path of ['./', ...PAGES.map(([p]) => p), './404.html']) {
  test(`${path}: every link within the site works`, async ({ page, request }) => {
    await page.goto(path);
    const origin = new URL(page.url()).origin;
    const hrefs = await page
      .locator('a[href], link[href]')
      .evaluateAll((els) =>
        els
          .filter((el) => el.getAttribute('rel') !== 'canonical')
          .map((el) => (el as HTMLAnchorElement).href),
      );
    const local = hrefs.filter((href) => new URL(href).origin === origin);
    expect(local.length).toBeGreaterThan(5);
    for (const href of local) expect((await request.get(href)).status(), href).toBe(200);
  });
}

test('the main page opens footer links in a new tab', async ({ page, context }) => {
  await page.goto('./');
  const opened = context.waitForEvent('page');
  await page.locator('footer').getByRole('link', { name: 'About' }).click();
  const about = await opened;
  await expect(about.getByRole('heading', { level: 1, name: 'About' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready'); // still open
});

test('search and social tags point at the public site', async ({ page }) => {
  await page.goto('./about.html');
  const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
  expect(canonical).toMatch(/^https:\/\/.+\/about\.html$/);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical!);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    /^https:\/\/.+\/og\.png$/,
  );
  await page.goto('./404.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

test('Report a problem carries the version and browser, never the search', async ({ page }) => {
  // A share link, so the page address holds a search too.
  const hash = '#v1:' + 'N4IgdghgtgpiBcIAuMkgDQgA4EcRA';
  await page.goto(`./${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await page.locator('.cm-content').click();
  await page.keyboard.type('index=topsecret');
  const href = await page.getByRole('link', { name: 'Report a problem' }).getAttribute('href');
  const url = new URL(href!);
  expect(url.hostname).toBe('github.com');
  const body = url.searchParams.get('body')!;
  expect(body).toMatch(/Version: v\d+\.\d+\.\d+ · style v\d+/);
  expect(body).toContain(`Browser: ${await page.evaluate(() => navigator.userAgent)}`);
  expect(decodeURIComponent(href!)).not.toContain('topsecret');
  expect(href).not.toContain('N4Ig');
});
