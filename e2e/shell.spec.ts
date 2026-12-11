// The static shell loads under the base path with the production security policy, and the bundle runs.
import { CSP_POLICY, REFERRER_POLICY } from '../packages/web/build/html-plugins.ts';
import { expect, test } from './fixtures.ts';

// Relative paths keep BASE_PATH (page.goto('/') would drop it).
for (const path of ['./', './about.html', './privacy.html', './style-guide.html', './404.html']) {
  test(`${path} carries the security policy and referrer meta`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    const csp = page.locator('meta[http-equiv="Content-Security-Policy"]');
    await expect(csp).toHaveCount(1);
    await expect(csp).toHaveAttribute('content', CSP_POLICY);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', REFERRER_POLICY);
    await expect(page.locator('footer')).toContainText(
      'Not affiliated with or endorsed by Splunk LLC or Cisco.',
    );
  });
}

test('main page loads and its script runs under the policy', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveTitle(/makepretty/);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await expect(page.getByRole('region', { name: 'SPL editor' })).toBeVisible();
});
