// Every e2e spec imports `test` from here. The auto fixture makes every test a no-egress test:
// it fails at teardown if the page contacted another origin, hit the security policy, or threw.
import { test as base, expect } from '@playwright/test';
import { watchEgress, type EgressLog } from './egress.ts';

export const test = base.extend<{ egress: EgressLog }>({
  egress: [
    async ({ page, baseURL }, use) => {
      if (!baseURL) throw new Error('baseURL is not configured');
      const log = await watchEgress(page, baseURL);
      await use(log);
      const evidence = `requests seen:\n  ${log.seen.join('\n  ')}`;
      expect(log.outbound, `requests to other origins\n${evidence}`).toEqual([]);
      expect(log.violations, 'security-policy violations').toEqual([]);
      expect(log.errors, 'page errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
