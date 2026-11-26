// Live smoke test (CLAUDE.md §11), run by deploy.yml after each deploy against SMOKE_URL.
// Retries for up to 2 minutes, because GitHub Pages' CDN can serve the previous version for a while.
// TODO(phase 2): format a sample query. TODO(phase 4): the service worker registers.
import { expect, test } from '@playwright/test';
import { CSP_POLICY } from '../../packages/web/build/html-plugins.ts';
import { watchEgress } from '../egress.ts';

test('live site loads with the security policy and makes no outbound requests', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('baseURL is not configured');
  const log = await watchEgress(page, baseURL);

  await expect(async () => {
    log.outbound.length = 0;
    log.violations.length = 0;
    log.errors.length = 0;
    // Cache-buster on the HTML only, so a stale CDN copy is less likely on retry.
    const res = await page.goto(`./?smoke=${Date.now()}`, { waitUntil: 'networkidle' });
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/SPL Formatter/, { timeout: 5_000 });
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      'content',
      CSP_POLICY,
      { timeout: 5_000 },
    );
    await expect(page.locator('html')).toHaveAttribute('data-app', 'ready', { timeout: 5_000 });
    expect(log.outbound, `requests seen:\n  ${log.seen.join('\n  ')}`).toEqual([]);
    expect(log.violations).toEqual([]);
    expect(log.errors).toEqual([]);
  }).toPass({ timeout: 120_000, intervals: [5_000, 10_000] });
});
