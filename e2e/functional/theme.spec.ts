// Step 3.5 (CLAUDE.md §10): the light/dark/system switch.
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures.ts';

const SETTINGS_KEY = 'makepretty:settings';
const LIGHT = 'rgb(255, 255, 255)';
const DARK = 'rgb(20, 21, 25)';

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function choose(page: Page, theme: string): Promise<void> {
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  await drawer.getByLabel(theme, { exact: true }).check();
  await drawer.getByRole('button', { name: 'Close' }).click();
}

test('follows the system by default, and as it changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  await expect.poll(() => background(page)).toBe(LIGHT);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => background(page)).toBe(DARK);
});

for (const [system, choice, expected] of [
  ['light', 'Dark', DARK],
  ['dark', 'Light', LIGHT],
] as const) {
  test(`${choice} overrides a ${system} system, right away and on every page`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: system });
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
    await choose(page, choice);
    await expect.poll(() => background(page)).toBe(expected);
    for (const path of ['./', './about.html', './404.html']) {
      await page.goto(path);
      expect(await background(page)).toBe(expected);
    }
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
    await choose(page, 'Same as system');
    await expect.poll(() => background(page)).toBe(system === 'dark' ? DARK : LIGHT);
  });
}

test('the line numbers and cursor follow the theme too', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('./');
  await expect(page.locator('.cm-gutters')).toHaveCSS('background-color', 'rgb(29, 31, 36)');
  await expect(page.locator('.cm-content')).toHaveCSS('caret-color', 'rgb(230, 232, 235)');
});

test('a saved theme is applied before the page draws', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(
    (key) => localStorage.setItem(key, '{"v":1,"theme":"dark"}'),
    SETTINGS_KEY,
  );
  // Without the bundle, only theme-init.js can have set it.
  await page.route('**/assets/index-*.js', (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }),
  );
  await page.goto('./');
  expect(await background(page)).toBe(DARK);
});

test('a share link leaves the theme alone, and the theme saves no link settings', async ({
  page,
}) => {
  const { default: LZString } = await import('lz-string');
  const payload = { t: 'index=a', o: { indent: 'tab', theme: 'dark' } };
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`./#v1:${LZString.compressToEncodedURIComponent(JSON.stringify(payload))}`);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  expect(await background(page)).toBe(LIGHT);
  await choose(page, 'Dark');
  await expect.poll(() => background(page)).toBe(DARK);
  const saved = await page.evaluate((k) => localStorage.getItem(k), SETTINGS_KEY);
  expect(JSON.parse(saved!)).toMatchObject({ indent: 4, theme: 'dark' });
});

test('high contrast in the system wins over a light theme', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await choose(page, 'Light');
  await expect.poll(() => background(page)).toBe('rgb(0, 0, 0)');
});
