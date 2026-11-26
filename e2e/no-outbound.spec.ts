// CLAUDE.md §6 Privacy: the page makes no outbound requests at all. (The fixture checks this after
// every test; this spec makes it explicit and proves the detector actually detects.)
import { test as plain } from '@playwright/test';
import { watchEgress } from './egress.ts';
import { expect, test } from './fixtures.ts';

test('loading the page contacts no other origin', async ({ page, egress }) => {
  await page.goto('./', { waitUntil: 'networkidle' });
  expect(egress.seen.length, 'should have seen the page load').toBeGreaterThan(0);
  expect(egress.outbound, `requests seen:\n  ${egress.seen.join('\n  ')}`).toEqual([]);
});

plain.describe('detector self-test', () => {
  plain(
    'records a cross-origin navigation and a policy-blocked request',
    async ({ page, baseURL }) => {
      if (!baseURL) throw new Error('baseURL is not configured');
      const log = await watchEgress(page, baseURL);
      // Never touch the real network: answer the fake origin locally.
      await page.route('https://egress-test.invalid/**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' }),
      );
      await page.goto('./');

      // Blocked by img-src 'self' → must show up as a policy violation.
      await page.evaluate(() => {
        const img = document.createElement('img');
        img.src = 'https://egress-test.invalid/pixel.png';
        img.alt = '';
        document.body.append(img);
      });
      await expect.poll(() => log.violations.length).toBeGreaterThan(0);
      expect(log.violations[0]).toContain('img-src');

      // Top-level navigation isn't covered by the policy → must show up as an outbound request.
      await page.evaluate(() => {
        window.location.href = 'https://egress-test.invalid/leak';
      });
      await expect
        .poll(() => log.outbound)
        .toContainEqual(expect.stringContaining('https://egress-test.invalid/leak'));
    },
  );
});
