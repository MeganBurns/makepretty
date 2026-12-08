// CLAUDE.md §6: the production security policy enforces Trusted Types and blocks string-to-code,
// and the app runs with no violations during normal use. No Trusted Types policy is registered yet
// (it lands with the service worker, playbook 4.4 / audit SEC-1), so every HTML and script sink must
// throw. Tests that trigger a violation on purpose assert exactly what was reported and then clear
// it, so the egress fixture's teardown still checks everything else. That also proves the detector
// sees Trusted Types violations, so the "normal use" test can't pass by accident.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import type { EgressLog } from './egress.ts';

const TT_SINK = 'require-trusted-types-for blocked trusted-types-sink';

async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
}

/**
 * Runs `attempt` as a page task and returns the error it threw ("ok" if none). It must not run
 * inside page.evaluate itself: Chromium exempts DevTools-protocol evaluation from the eval check
 * (as it does for the DevTools console), so eval() would succeed there and prove nothing.
 */
async function inPageTask(page: Page, attempt: string): Promise<string> {
  return page.evaluate(
    (code) =>
      new Promise<string>((resolve) => {
        const attempts: Record<string, () => unknown> = {
          // The sinks below are the CLAUDE.md §6 bans, used on purpose to prove the browser blocks them.
          innerHTML: () => {
            const div = document.createElement('div');
            // eslint-disable-next-line no-restricted-properties -- deliberate: must throw under Trusted Types
            div.innerHTML = '<img src=x>';
            return div.childElementCount;
          },
          // eslint-disable-next-line no-eval, @typescript-eslint/no-unsafe-return -- deliberate: must be blocked
          eval: () => (0, eval)('1 + 1'),
          Function: (): unknown =>
            // eslint-disable-next-line no-new-func, no-restricted-syntax, @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- deliberate: must be blocked
            new Function('return 1')(),
          createPolicyEvil: () =>
            (
              window as unknown as { trustedTypes: TrustedTypePolicyFactory }
            ).trustedTypes.createPolicy('evil', {}),
          createPolicyApp: () =>
            (
              window as unknown as { trustedTypes: TrustedTypePolicyFactory }
            ).trustedTypes.createPolicy('app-policy', {}).name,
        };
        setTimeout(() => {
          try {
            resolve(`ok ${String(attempts[code]?.())}`);
          } catch (e) {
            resolve(`${(e as Error).name}: ${(e as Error).message}`);
          }
        }, 0);
      }),
    attempt,
  );
}

/** Waits for exactly the expected violations and console errors, then clears them. */
async function expectAndClear(
  egress: EgressLog,
  violations: string[],
  errorSubstrings: string[],
): Promise<void> {
  await expect.poll(() => egress.violations).toEqual(violations);
  expect(egress.errors).toHaveLength(errorSubstrings.length);
  errorSubstrings.forEach((s, i) => expect(egress.errors[i]).toContain(s));
  egress.violations.length = 0;
  egress.errors.length = 0;
}

// The DOM lib types don't include Trusted Types yet; only what these tests touch.
interface TrustedTypePolicyFactory {
  createPolicy(name: string, rules: object): { name: string };
}

test('assigning a plain string to innerHTML throws a TypeError', async ({ page, egress }) => {
  await openApp(page);
  expect(await inPageTask(page, 'innerHTML')).toMatch(/^TypeError: .*TrustedHTML/);
  await expectAndClear(egress, [TT_SINK], ["requires 'TrustedHTML' assignment"]);
});

for (const attempt of ['eval', 'Function'] as const) {
  test(`${attempt === 'eval' ? 'eval()' : 'new Function()'} is blocked`, async ({
    page,
    egress,
  }) => {
    await openApp(page);
    expect(await inPageTask(page, attempt)).toMatch(/^EvalError: .*'unsafe-eval'/);
    // Chromium checks Trusted Types (TrustedScript) before script-src, and reports it that way.
    await expectAndClear(egress, [TT_SINK], ["requires 'TrustedScript' assignment"]);
  });
}

test('only the app-policy name may create a Trusted Types policy', async ({ page, egress }) => {
  await openApp(page);
  expect(await inPageTask(page, 'createPolicyEvil')).toMatch(/^TypeError: .*"evil" disallowed/);
  await expectAndClear(
    egress,
    ['trusted-types blocked trusted-types-policy'],
    ["TrustedTypePolicy named 'evil' violates"],
  );
  // Proves the policy name playbook 4.4 will register is allowed (this page is thrown away).
  expect(await inPageTask(page, 'createPolicyApp')).toBe('ok app-policy');
});

test('normal use (type, paste, highlight, hidden characters) causes no violations', async ({
  page,
  egress,
}) => {
  await openApp(page);
  const content = page.locator('.cm-content');

  // Type (into an empty editor: first load shows an example query).
  await content.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await content.pressSequentially('search index=main "error | timeout" | stats count');
  await expect(page.locator('.cm-tok-string')).toHaveText('"error | timeout"');
  await expect(page.locator('.cm-tok-command-transforming')).toHaveText('stats');

  // Paste: the editor must take text/plain only, never the HTML flavour (CLAUDE.md §6).
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await content.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'index=web | eval x="a" | table x');
    data.setData('text/html', '<img src=x data-pasted="1"><b>bold</b>');
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(content).toHaveText('index=web | eval x="a" | table x');
  await expect(page.locator('[data-pasted], #editor b')).toHaveCount(0);
  await expect(page.locator('.cm-tok-string')).toHaveText('"a"');

  // Hidden characters: zero-width space, bidi override, full-width pipe, plus the hover tooltip.
  await page.keyboard.press('ControlOrMeta+End');
  // The bidi override goes last: it visually reverses the rest of its line, moving the hover target.
  await content.pressSequentially(' \uFF5C stats count a\u200Bb c\u202Ed');
  const flagged = page.locator('.cm-hidden-char');
  await expect(flagged).toHaveCount(3);
  await flagged.filter({ hasText: '\uFF5C' }).hover();
  await expect(page.locator('.cm-tooltip .cm-hidden-char-tooltip')).toBeVisible();

  expect(egress.violations).toEqual([]);
  expect(egress.errors).toEqual([]);
});
