// Watches a page for anything that could leak data or signals a broken security policy (CLAUDE.md §6):
// requests to another origin, security-policy violations (attempts the policy blocked before they
// reached the network) and uncaught errors. Shared by the e2e fixture, the detector self-test and smoke.
import type { Page } from '@playwright/test';

export interface EgressLog {
  /** Requests to any origin other than the site's own. */
  outbound: string[];
  /** `securitypolicyviolation` events: directive + blocked URI. */
  violations: string[];
  /** Uncaught exceptions and console errors. */
  errors: string[];
  /** Every request seen, for evidence in failure messages. */
  seen: string[];
}

const NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);

export async function watchEgress(page: Page, siteURL: string): Promise<EgressLog> {
  const origin = new URL(siteURL).origin;
  const log: EgressLog = { outbound: [], violations: [], errors: [], seen: [] };

  // Context-level, so requests from workers and popups are caught too.
  page.context().on('request', (req) => {
    const url = new URL(req.url());
    log.seen.push(`${req.method()} ${req.url()}`);
    if (NETWORK_PROTOCOLS.has(url.protocol) && url.origin !== origin) {
      log.outbound.push(`${req.method()} ${req.url()}`);
    }
  });
  page.on('pageerror', (err) => log.errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.errors.push(`console.error: ${msg.text()}`);
  });

  // The exposed binding survives navigations; the init script runs before any page script.
  await page.exposeFunction('__reportPolicyViolation', (entry: string) => {
    log.violations.push(entry);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const report = (window as unknown as { __reportPolicyViolation: (s: string) => void })
        .__reportPolicyViolation;
      void report(`${e.effectiveDirective} blocked ${e.blockedURI}`);
    });
  });

  return log;
}
