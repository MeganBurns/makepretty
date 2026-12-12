// The offline single file (CLAUDE.md §8, ADR 0015), opened from disk with the network off: it must
// load, run under its hash-based security policy, format a search and copy it, fetching nothing but
// itself. The egress fixture still fails the test on security-policy violations and page errors.
// Needs packages/web/dist-offline/makepretty.html (`npm run build:offline`, part of `ci:check`).
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test as baseTest } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { pasteText } from './paste.ts';

const FILE = fileURLToPath(
  new URL('../packages/web/dist-offline/makepretty.html', import.meta.url),
);
const MESSY = 'index=web   |stats count by host|sort - count';
const FORMATTED = 'index=web\n| stats count by host\n| sort - count';

test('opens from file:// with no network, formats a search and copies it', async ({
  page,
  context,
  browserName,
}) => {
  expect(existsSync(FILE), `${FILE} is missing: run \`npm run build:offline\``).toBe(true);
  const url = pathToFileURL(FILE).href;
  const requests: string[] = [];
  page.context().on('request', (req) => requests.push(req.url()));
  // Block every network request (setOffline alone doesn't cover all of them); file:// stays readable.
  await context.route(
    (u) => u.protocol !== 'file:',
    (route) => route.abort(),
  );
  await context.setOffline(true);
  // Chromium is the only browser where Playwright can grant clipboard access (the app only writes).
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  await page.goto(url);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await expect(page.locator('.version')).toContainText(/^v\d+\.\d+\.\d+ · style v\d+/);

  await pasteText(page, MESSY);
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect
    .poll(async () => (await page.locator('.cm-content .cm-line').allTextContents()).join('\n'))
    .toBe(FORMATTED);

  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.locator('#status')).toHaveText('Copied ✓ (text)');
  if (browserName === 'chromium')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(FORMATTED);

  // Nothing was fetched but the file itself (inline scripts and styles make no requests). Firefox
  // reports no request event for a file:// navigation, so the file itself may be missing from the list.
  expect(requests.filter((r) => r !== url)).toEqual([]);
});

// Its own test (plain Playwright `test`): the blocked attempts below raise security-policy
// violations, which the egress fixture would rightly count as failures.
baseTest('its security policy is in force from file://', async ({ page }) => {
  await page.goto(pathToFileURL(FILE).href);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  // (No eval() probe: Playwright evaluates over CDP, which exempts eval from the policy.)
  const results = await page.evaluate(async () => {
    const attempt = async (fn: () => unknown): Promise<string> => {
      try {
        await fn();
        return 'ran';
      } catch {
        return 'blocked';
      }
    };
    return {
      // Trusted Types: script text and HTML sinks throw.
      scriptText: await attempt(() => {
        document.createElement('script').text = 'window.ran = 1';
      }),
      html: await attempt(() => {
        // eslint-disable-next-line no-restricted-properties -- deliberate: must throw under Trusted Types
        document.createElement('div').innerHTML = '<b>x</b>';
      }),
      // connect-src 'none'.
      fetch: await attempt(() => fetch('data:text/plain,x')),
    };
  });
  expect(results).toEqual({ scriptText: 'blocked', html: 'blocked', fetch: 'blocked' });
});
