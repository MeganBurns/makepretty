// Step 3.2 (CLAUDE.md §6 "Places text is output", §10): Copy text / HTML / Markdown. Reads the
// clipboard back (the *test* is granted clipboard-read; the app never asks for it) and parses the
// HTML with the browser's real HTML parser. A MutationObserver proves copying inserts nothing into
// the page; the egress fixture fails on security-policy violations, outbound requests and errors.
// Chromium only: Playwright can grant clipboard permissions only there.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import fc from 'fast-check';
import { expect, test } from '../fixtures.ts';

test.skip(({ browserName }) => browserName !== 'chromium', 'clipboard permissions: Chromium only');

test.beforeEach(async ({ context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(baseURL!).origin,
  });
});

async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
}

/** Replaces the editor text with a plain-text paste (as a user would). */
async function pasteText(page: Page, text: string): Promise<void> {
  const content = page.locator('.cm-content');
  await content.click();
  await page.keyboard.press('ControlOrMeta+A');
  await content.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}

interface Clip {
  types: string[];
  html: string | null;
  text: string | null;
  /** The HTML flavour's <pre> text, as Chromium's HTML parser reads it. */
  preText: string | null;
}

/**
 * Everything on the clipboard. The HTML is parsed in a separate about:blank page: DOMParser is a
 * Trusted Types sink, and calling it inside the app would (rightly) trip the app's own policy.
 */
async function readClipboard(page: Page): Promise<Clip> {
  const { types, html, text } = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (!item) return { types: [], html: null, text: null };
    const read = async (type: string) =>
      item.types.includes(type) ? (await item.getType(type)).text() : null;
    return {
      types: [...item.types],
      html: await read('text/html'),
      text: await read('text/plain'),
    };
  });
  let preText: string | null = null;
  if (html !== null) {
    const blank = await page.context().newPage();
    preText = await blank.evaluate(
      (h) =>
        new DOMParser().parseFromString(h, 'text/html').querySelector('pre')?.textContent ?? null,
      html,
    );
    await blank.close();
  }
  return { types, html, text, preText };
}

/** Starts recording DOM changes; `report()` summarises anything a copy must never do. */
async function watchDom(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const found: string[] = [];
    (window as unknown as { __copyDom: string[] }).__copyDom = found;
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && r.attributeName?.toLowerCase().startsWith('on')) {
          found.push(`attribute ${r.attributeName}`);
        }
        for (const node of r.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.closest('.cm-editor')) {
            // CodeMirror redraws its own lines and cursors; it must still never get these.
            if (node.matches('script, iframe, object, embed, img, svg, style, link')) {
              found.push(`editor <${node.localName}>`);
            }
          } else {
            found.push(`element <${node.localName}> in ${r.target.nodeName}`);
          }
        }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  return () =>
    page.evaluate(() => (window as unknown as { __copyDom: string[] }).__copyDom.slice());
}

const status = (page: Page) => page.locator('#status');
const QUERY = 'index=web "<b>&amp;</b>" ```note``` | stats count by `host_macro` | where x<1';

async function copyAs(page: Page, format: 'HTML' | 'Markdown'): Promise<void> {
  await page.getByRole('button', { name: 'Copy as…' }).click();
  await page.getByRole('button', { name: format === 'HTML' ? /^HTML/ : /^Markdown/ }).click();
}

test('Copy puts the exact editor text on the clipboard and says so', async ({ page }) => {
  await openApp(page);
  await pasteText(page, QUERY);
  const report = await watchDom(page);
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toHaveText('Copied ✓ (text)');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(QUERY);
  expect(await report()).toEqual([]);
});

test('Copy as HTML puts coloured HTML and plain text on the clipboard together', async ({
  page,
}) => {
  await openApp(page);
  await pasteText(page, QUERY);
  const report = await watchDom(page);
  await copyAs(page, 'HTML');
  await expect(status(page)).toHaveText('Copied ✓ (HTML)');
  await expect(page.locator('#copy-menu')).toBeHidden();

  const clip = await readClipboard(page);
  expect(clip.types).toEqual(expect.arrayContaining(['text/html', 'text/plain']));
  expect(clip.text).toBe(QUERY);
  expect(clip.preText).toBe(QUERY);
  expect(clip.html).toContain('style="color:#7a3b9e;font-weight:600">stats</span>');
  expect(clip.html).not.toContain('class=');
  expect(clip.html).not.toMatch(/<script|<img|onerror|onload/i);
  expect(await report()).toEqual([]);
  await expect(page.locator('body script:not([type="module"])')).toHaveCount(0);
});

test('Copy as Markdown uses a fence longer than any backtick run', async ({ page }) => {
  await openApp(page);
  const q = 'index=web ```` four ```` | eval x=`m(1)`';
  await pasteText(page, q);
  const report = await watchDom(page);
  await copyAs(page, 'Markdown');
  await expect(status(page)).toHaveText('Copied ✓ (Markdown)');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `\`\`\`\`\`spl\n${q}\n\`\`\`\`\`\n`,
  );
  expect(await report()).toEqual([]);
});

test('Copy works on the formatted text after Format', async ({ page }) => {
  await openApp(page);
  await pasteText(page, 'index=web   |stats count by host|sort - count');
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect(status(page)).toContainText('Formatted');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toHaveText('Copied ✓ (text)');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'index=web\n| stats count by host\n| sort - count',
  );
});

test('empty editor: Copy explains there is nothing to copy', async ({ page }) => {
  await openApp(page);
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toContainText('Nothing to copy yet');
});

// Real-parser round trip: SPL-shaped queries full of markup characters, backticks, hidden
// characters and leading newlines go in through a paste and come back out of the clipboard's
// text/html flavour, parsed by Chromium, exactly. (Excludes \r, which CodeMirror turns into \n, and
// U+0000, which HTML can't carry; the text/plain flavour is exact for those too.)
const fragment = fc.constantFrom(
  '`',
  '```c```',
  '````',
  '<',
  '>',
  '&',
  '&amp;',
  '&lt;',
  '"',
  "'",
  '</pre>',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  ']]>',
  '<!--',
  '|',
  '[',
  ']',
  ' ',
  '  ',
  '\t',
  '\n',
  'index=web',
  'stats count by host',
  'eval x="a|b"',
  'rex "(?<f>\\d+)"',
  '$tok$',
  '‮',
  '​',
  ' ',
  '｜',
  '“q”',
);
const samples = fc.sample(
  fc.array(fragment, { minLength: 1, maxLength: 40 }).map((p) => p.join('')),
  { numRuns: 24, seed: 3202 },
);
samples.push('\nleading newline | stats count', '\n\n two leading', 'trailing\n\n');

test('round trip: copied HTML read back by the browser equals the query exactly', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openApp(page);
  const report = await watchDom(page);
  for (const query of samples) {
    await pasteText(page, query);
    await copyAs(page, 'HTML');
    await expect(status(page)).toHaveText('Copied ✓ (HTML)');
    const clip = await readClipboard(page);
    expect(clip.text, JSON.stringify(query)).toBe(query);
    expect(clip.preText, JSON.stringify(query)).toBe(query);
    await page.locator('#status-dismiss').click();
  }
  expect(await report()).toEqual([]);
});

test('without clipboard access, Copy explains how to copy by hand', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined });
    Reflect.deleteProperty(window, 'ClipboardItem');
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toContainText("Couldn't copy: this browser blocked clipboard access");
  await copyAs(page, 'HTML');
  await expect(status(page)).toContainText("Couldn't copy as HTML");
});

test('the Copy as menu works from the keyboard and has no accessibility violations', async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Copy as…' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#copy-menu')).toBeVisible();
  await expect(page.getByRole('button', { name: /^HTML/ })).toBeFocused();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /^Markdown/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Copied ✓ (Markdown)');
  await expect(page.locator('#copy-menu')).toBeHidden();
});
