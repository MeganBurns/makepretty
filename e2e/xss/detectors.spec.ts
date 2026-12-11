// Plants each thing the XSS suite looks for and proves it is detected, so the suite can't pass just
// because a detector is broken.
import type { Page } from '@playwright/test';
import {
  blankTab,
  editorText,
  expect,
  openApp,
  renderLive,
  setText,
  storedData,
  test,
  type Guard,
} from './harness.ts';
import { PAYLOADS } from './payloads.ts';

test.skip(({ browserName }) => browserName !== 'chromium', 'clipboard permissions: Chromium only');

/** Waits for `expected` to be detected, then leaves the page and clears any late reports. */
async function expectDetected(page: Page, guard: Guard, expected: string): Promise<void> {
  const seen: string[] = [];
  await expect
    .poll(async () => {
      seen.push(...(await guard.drain(page)));
      return seen.join('\n');
    })
    .toContain(expected);
  await page.goto('about:blank');
  await guard.drain(page);
}

for (const tag of ['script', 'iframe', 'object', 'embed', 'img', 'svg']) {
  test(`detects an added <${tag}>, even inside another element`, async ({ page, guard }) => {
    await openApp(page);
    await page.evaluate((t) => {
      const wrapper = document.createElement('div');
      wrapper.append(document.createElement(t));
      document.body.append(wrapper);
    }, tag);
    await expectDetected(page, guard, `element <${tag}>`);
  });
}

test('detects an on* attribute already on an added element', async ({ page, guard }) => {
  await page.goto('about:blank'); // in the app itself, Trusted Types refuses the attribute (below)
  await page.evaluate(() => {
    const wrapper = document.createElement('div');
    const child = document.createElement('b');
    child.setAttribute('onclick', 'alert(1)');
    wrapper.append(child);
    document.body.append(wrapper);
  });
  await expectDetected(page, guard, 'attribute onclick on <b>');
});

test('detects an on* attribute set on an existing element', async ({ page, guard }) => {
  await page.goto('about:blank');
  await page.evaluate(() => document.body.setAttribute('onmouseover', 'alert(1)'));
  await expectDetected(page, guard, 'attribute onmouseover on <body>');
});

test('in the app, an on* attribute is refused outright, and that is detected too', async ({
  page,
  guard,
}) => {
  await openApp(page);
  const error = await page.evaluate(() => {
    try {
      document.body.setAttribute('onmouseover', 'alert(1)');
      return 'allowed';
    } catch (e) {
      return (e as Error).name;
    }
  });
  expect(error).toBe('TypeError');
  await expectDetected(page, guard, 'require-trusted-types-for blocked');
});

test('detects a javascript: link', async ({ page, guard }) => {
  await openApp(page);
  await page.evaluate(() => {
    const a = document.createElement('a');
    a.setAttribute('href', ' JavaScript:alert(1)');
    document.body.append(a);
  });
  await expectDetected(page, guard, 'attribute href=javascript:');
});

test('detects a dialog', async ({ page, guard }) => {
  await openApp(page);
  await page.evaluate(() => alert('planted'));
  await expectDetected(page, guard, 'dialog alert: planted');
});

test('detects a request, even to this site', async ({ page, guard }) => {
  await openApp(page);
  await page.evaluate(() => fetch('./?leak=1').then((r) => r.text()));
  await expectDetected(page, guard, '?leak=1');
});

test('rendering copied HTML runs and reports unescaped markup', async ({
  page,
  context,
  guard,
}) => {
  const tab = await blankTab(context);
  const { unexpected } = await renderLive(tab, '<pre>a<img src=x onerror=alert(1)><!--c--></pre>b');
  expect(unexpected).toEqual(
    expect.arrayContaining(['<img>', 'onerror="alert(1)"', 'comment', 'text outside <pre>']),
  );
  await tab.waitForTimeout(100); // let the handler run before leaving
  await expectDetected(page, guard, 'dialog alert: 1');
});

test('detects query text left in storage, the title or the address', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    localStorage.setItem('a', 'planted-local');
    sessionStorage.setItem('b', 'planted-session');
    document.cookie = 'c=planted-cookie';
    document.title = 'planted-title';
    history.replaceState('planted-state', '', '#planted-url');
  });
  const stored = await storedData(page);
  for (const where of ['local', 'session', 'cookie', 'title', 'state', 'url']) {
    expect(stored).toContain(`planted-${where}`);
  }
});

test('the editor check reads the whole document, not just what is on screen', async ({ page }) => {
  await openApp(page);
  const big = PAYLOADS.find((p) => p.text.length === 1_000_000)!;
  await setText(page, { 'text/plain': big.text });
  expect((await editorText(page)) === big.text).toBe(true);
});
