// Every XSS payload through every way text gets in (CLAUDE.md §6 "Treat all input as plain text").
// For each: nothing is injected or sent (the guard), and the editor holds exactly the payload.
import type { Page } from '@playwright/test';
import { EXAMPLES } from '../../packages/web/src/examples.ts';
import { firePaste } from '../paste.ts';
import {
  blankTab,
  clearEditor,
  editorText,
  expect,
  expectSameText,
  forEachPayload,
  openApp,
  press,
  selectAll,
  setText,
  SETTINGS_KEY,
  status,
  test,
  v1,
} from './harness.ts';
import { fitsInLink, PAYLOADS, typeable } from './payloads.ts';

test.beforeEach(() => test.setTimeout(90_000));

const FIRST_EXAMPLE = EXAMPLES[0]!.text;
/** Added to payloads that must not show up anywhere, so short ones can't match by accident. */
const MARK = 'zqNEVERSHOWN';

/** Drops `data` on the editor. Returns whether the page took the drop (or the browser would). */
function drop(page: Page, data: { file?: string; text?: string; html?: string }): Promise<boolean> {
  return page.locator('.cm-content').evaluate((el, d) => {
    const dataTransfer = new DataTransfer();
    if (d.file !== undefined) {
      dataTransfer.items.add(new File([d.file], 'evil.html', { type: 'text/html' }));
    }
    if (d.text !== undefined) dataTransfer.setData('text/plain', d.text);
    if (d.html !== undefined) dataTransfer.setData('text/html', d.html);
    const { left, top } = el.getBoundingClientRect();
    const event = new DragEvent('drop', {
      dataTransfer,
      clientX: left + 5,
      clientY: top + 5,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  }, data);
}

const hostileHtml = (payload: string): string =>
  `<b data-hostile>HTML FLAVOUR</b><img src=x onerror=alert(1)><script>alert(1)</script>${payload}`;

test('typing', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS.filter(typeable), async ({ name, text }) => {
    await clearEditor(page);
    await page.keyboard.type(text);
    expectSameText(await editorText(page), text, name);
    await guard.check(page, name);
  });
});

test('pasting from a hostile page (real Ctrl+V): the HTML is ignored', async ({
  page,
  context,
  guard,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'needs the real clipboard: Chromium only');
  const hostile = await blankTab(context);
  await openApp(page);
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    // A copy handler, as on a real web page: unlike the clipboard API, its HTML isn't sanitised.
    await hostile.evaluate(
      ([plain, html]) => {
        document.addEventListener(
          'copy',
          (e) => {
            e.clipboardData!.setData('text/plain', plain!);
            e.clipboardData!.setData('text/html', html!);
            e.preventDefault();
          },
          { once: true },
        );
      },
      [text, hostileHtml(text)],
    );
    await hostile.keyboard.press('ControlOrMeta+C');
    const types = await page.evaluate(async () => (await navigator.clipboard.read())[0]?.types);
    expect(types, 'the clipboard offers both flavours').toEqual(
      expect.arrayContaining(['text/plain', 'text/html']),
    );

    await selectAll(page);
    await page.keyboard.press('ControlOrMeta+V');
    expectSameText(await editorText(page), text, name);
    await expect.soft(page.locator('[data-hostile]'), name).toHaveCount(0);
    await guard.check(page, name);
  });
});

test('pasting HTML with no plain text inserts nothing', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    await setText(page, { 'text/plain': 'before' });
    await page.keyboard.press('ControlOrMeta+End');
    await firePaste(page.locator('.cm-content'), { flavours: { 'text/html': hostileHtml(text) } });
    expectSameText(await editorText(page), 'before', name);
    await guard.check(page, name);
  });
});

test('dropping a file that claims to be HTML: its content is plain text', async ({
  page,
  guard,
}) => {
  await openApp(page);
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    await clearEditor(page);
    expect.soft(await drop(page, { file: text }), `${name}: drop handled by the page`).toBe(true);
    await expect(page.locator('.cm-placeholder')).toHaveCount(0); // the file is read asynchronously
    expectSameText(await editorText(page), text, name);
    await guard.check(page, name);
  });
});

test('dropping dragged text: its HTML is ignored', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    await clearEditor(page);
    expect.soft(await drop(page, { text, html: hostileHtml(text) }), name).toBe(true);
    expectSameText(await editorText(page), text, name);
    await guard.check(page, name);
  });
});

test('share link, opened fresh', async ({ page, guard }) => {
  await forEachPayload(PAYLOADS, async (payload) => {
    const { name, text } = payload;
    await openApp(page, v1({ t: text }));
    if (fitsInLink(payload)) {
      expectSameText(await editorText(page), text, name);
    } else {
      await expect.soft(status(page), name).toContainText('more than 100 KB');
      expectSameText(await editorText(page), FIRST_EXAMPLE, name);
    }
    expect.soft(page.url(), `${name}: link removed from the address bar`).not.toContain('#');
    await guard.check(page, name);
  });
});

/** 'before' counts as an edit, so a later link asks first (ui/link.ts): answer Replace. */
async function confirmReplace(page: Page): Promise<void> {
  await expect(page.locator('#link-confirm')).toBeVisible();
  await press(page, 'link-confirm-replace');
}

test('share link, pasted into the address bar of an open page', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS.filter(fitsInLink), async ({ name, text }) => {
    await setText(page, { 'text/plain': 'before' }); // also clears the last status message
    await page.evaluate(
      (hash) => {
        location.hash = hash;
      },
      v1({ t: text }),
    );
    await confirmReplace(page);
    await expect(status(page), name).toContainText('Opened a shared search');
    expectSameText(await editorText(page), text, name);
    expect.soft(page.url(), `${name}: link removed from the address bar`).not.toContain('#');
    await guard.check(page, name);
  });
});

test('share link options: invalid values are dropped', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS.filter(fitsInLink), async ({ name, text }) => {
    const bad = (text + MARK).slice(-8_000);
    await setText(page, { 'text/plain': 'before' });
    const o = {
      indent: bad,
      pipePosition: bad,
      keywordCase: bad,
      breakLongLists: bad,
      printWidth: bad,
      [bad]: bad,
      ['__proto__']: { indent: 2 },
    };
    await page.evaluate(
      (hash) => {
        location.hash = hash;
      },
      v1({ t: 'index=web', o }),
    );
    await confirmReplace(page);
    // The message for a link with no valid options.
    await expect(status(page), name).toHaveText('Opened a shared search. Press Format to tidy it.');
    await expectNotInPage(page, name);
    await guard.check(page, name);
  });
});

test('malformed share links: the message never quotes the link', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    const bad = (text + MARK).slice(-8_000);
    for (const [prefix, message] of [
      ['v1:', 'damaged or incomplete'],
      ['v9:', 'newer version'],
    ] as const) {
      await setText(page, { 'text/plain': 'before' });
      await page.evaluate((hash) => {
        location.hash = hash;
      }, prefix + bad);
      await expect(status(page), name).toContainText(message);
      expectSameText(await editorText(page), 'before', name);
      await expectNotInPage(page, name);
      await guard.check(page, `${name} (${prefix})`);
    }
  });
});

test('query parameters are never read', async ({ page }) => {
  const q = encodeURIComponent(`<img src=x onerror=alert(1)>${MARK}`);
  // This one request carries a query string on purpose, so it's answered without the parameter.
  await page.goto('./');
  await page.evaluate((s) => history.replaceState(null, '', `?q=${s}&t=${s}`), q);
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  expectSameText(await editorText(page), FIRST_EXAMPLE, 'query parameters');
  await expectNotInPage(page, 'query parameters');
});

test('tampered settings in local storage', async ({ page, guard }) => {
  await openApp(page);
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    const bad = text + MARK;
    const field = bad.slice(-20_000); // seven copies of 1 MB wouldn't fit in storage
    const everyField = JSON.stringify({
      v: 1,
      indent: field,
      pipePosition: field,
      keywordCase: field,
      breakLongLists: field,
      printWidth: field,
      [field]: field,
      ['__proto__']: { indent: 2, polluted: field },
      constructor: { prototype: { polluted: field } },
    });
    for (const [form, value] of [
      ['raw', bad],
      ['every field', everyField],
    ] as const) {
      const label = `${name} (${form})`;
      await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [SETTINGS_KEY, value]);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
      const state = await page.evaluate(() => ({
        indent: document.querySelector<HTMLInputElement>('input[name="indent"]:checked')?.value,
        width: document.querySelector<HTMLInputElement>('#opt-printWidth')?.value,
        polluted: 'polluted' in {},
      }));
      expect.soft(state, label).toEqual({ indent: '4', width: '100', polluted: false });
      await expectNotInPage(page, label);
      await guard.check(page, label);
    }
    expectSameText(await editorText(page), FIRST_EXAMPLE, name);
  });
});

test('examples menu replaces the payload, and undo brings it back exactly', async ({
  page,
  guard,
}) => {
  await openApp(page);
  let i = 0;
  await forEachPayload(PAYLOADS, async ({ name, text }) => {
    const example = EXAMPLES[i++ % EXAMPLES.length]!;
    await setText(page, { 'text/plain': text });
    await press(page, 'btn-examples');
    await page
      .locator('#examples-menu')
      .getByRole('button', { name: example.label })
      .evaluate((el: HTMLElement) => el.click());
    expectSameText(await editorText(page), example.text, name);
    await page.locator('.cm-content').focus();
    await page.keyboard.press('ControlOrMeta+Z');
    expectSameText(await editorText(page), text, `${name} after undo`);
    await guard.check(page, name);
  });
});

test('Windows line endings become \\n, and nothing else changes', async ({ page }) => {
  await openApp(page);
  await setText(page, { 'text/plain': 'a\r\n<img src=x onerror=alert(1)>\r\nb' });
  expect(await editorText(page)).toBe('a\n<img src=x onerror=alert(1)>\nb');
});

test('one character over 1 MB is refused, whether pasted or dropped', async ({ page }) => {
  await openApp(page);
  const big = PAYLOADS.find((p) => p.text.length === 1_000_000)!.text;
  await clearEditor(page);
  await drop(page, { file: `${big}x` });
  await expect(status(page)).toContainText('about 1 MB');
  await expect(page.locator('.cm-placeholder')).toBeVisible();
  await setText(page, { 'text/plain': `${big}x` });
  await expect(page.locator('.cm-placeholder')).toBeVisible();
  await press(page, 'btn-copy');
  await expect(status(page)).toContainText('Nothing to copy yet');
});

/** MARK is in no text or attribute anywhere in the page. */
async function expectNotInPage(page: Page, label: string): Promise<void> {
  const where = await page.evaluate((mark) => {
    const found: string[] = [];
    if (document.documentElement.textContent?.includes(mark)) found.push('text');
    for (const el of document.querySelectorAll('*')) {
      for (const { name, value } of el.attributes) {
        if (value.includes(mark)) found.push(`${el.localName}[${name}]`);
      }
    }
    return found;
  }, MARK);
  expect.soft(where, `${label}: must not be shown anywhere`).toEqual([]);
}
