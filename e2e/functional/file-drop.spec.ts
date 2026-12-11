// Dropped and pasted files (CLAUDE.md §6): too large is refused without being read, binary is refused,
// and nothing dropped on the page is opened by the browser.
import { writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures.ts';

const OVERSIZE = 'about 1 MB';
const FIVE_MB = 5_000_000;
const QUERY = 'index=web | stats count';
const status = (page: Page) => page.locator('#status');

interface TestWindow {
  __reads?: number;
  __sameDocument?: boolean;
}

/** Opens the app holding `QUERY`, with every way of reading a file counted. */
async function openApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as TestWindow;
    w.__reads = 0;
    const count = (proto: object, method: string): void => {
      const real = Reflect.get(proto, method) as (...args: unknown[]) => unknown;
      Reflect.set(proto, method, function (this: unknown, ...args: unknown[]) {
        w.__reads!++;
        return real.apply(this, args);
      });
    };
    for (const m of ['text', 'arrayBuffer', 'stream', 'slice']) count(Blob.prototype, m);
    for (const m of ['readAsText', 'readAsArrayBuffer', 'readAsDataURL', 'readAsBinaryString']) {
      count(FileReader.prototype, m);
    }
  });
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(QUERY);
  await expectText(page, QUERY);
  await page.evaluate(() => ((window as unknown as TestWindow).__sameDocument = true));
}

const expectText = (page: Page, text: string): Promise<void> =>
  expect(page.locator('.cm-content .cm-line')).toHaveText(text.split('\n'));

const reads = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).__reads);

type Dropped = { text: string } | { size: number } | { bytes: number[] } | { link: string };

/**
 * Drops on the middle of `selector`. Returns whether the page took the drop, and how long until the
 * page next painted (or, for `size`, until the status line had a message).
 */
function drop(
  page: Page,
  selector: string,
  what: Dropped,
): Promise<{ taken: boolean; ms: number }> {
  return page.locator(selector).evaluate(async (el, d) => {
    const dataTransfer = new DataTransfer();
    if ('link' in d) {
      dataTransfer.setData('text/uri-list', d.link);
      dataTransfer.setData('text/plain', d.link);
    } else {
      const body =
        'text' in d ? d.text : 'size' in d ? 'x'.repeat(d.size) : new Uint8Array(d.bytes);
      dataTransfer.items.add(new File([body], 'search.spl'));
    }
    const { left, top, width, height } = el.getBoundingClientRect();
    const event = new DragEvent('drop', {
      dataTransfer,
      clientX: left + width / 2,
      clientY: top + height / 2,
      bubbles: true,
      cancelable: true,
    });
    const start = performance.now();
    el.dispatchEvent(event);
    const frame = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(done));
    await frame();
    if ('size' in d) {
      while (
        !document.getElementById('status')?.textContent &&
        performance.now() - start < 10_000
      ) {
        await frame();
      }
    }
    return { taken: event.defaultPrevented, ms: performance.now() - start };
  }, what);
}

for (const [where, selector] of [
  ['on the editor', '.cm-content'],
  ['outside the editor', 'footer'],
] as const) {
  test(`a 5 MB file dropped ${where} is refused at once, unread`, async ({ page }) => {
    await openApp(page);
    const { taken, ms } = await drop(page, selector, { size: FIVE_MB });
    expect(taken).toBe(true);
    expect(ms).toBeLessThan(1000);
    await expect(status(page)).toContainText(OVERSIZE);
    expect(await reads(page)).toBe(0);
    await expectText(page, QUERY);
  });

  test(`a binary file dropped ${where} is refused`, async ({ page }) => {
    await openApp(page);
    await drop(page, selector, { bytes: [0x89, 0x50, 0x4e, 0x47, 0x1a, 0, 0, 0, 0x0d] });
    await expect(status(page)).toContainText("doesn't look like a plain text file");
    await expectText(page, QUERY);
  });
}

test('a file dropped outside the editor goes in at the cursor, as one undo step', async ({
  page,
}) => {
  await openApp(page);
  expect((await drop(page, 'footer', { text: '\n| head 5' })).taken).toBe(true);
  await expectText(page, `${QUERY}\n| head 5`);
  await page.keyboard.press('ControlOrMeta+Z');
  await expectText(page, QUERY);
});

test('a file that fits, but not on top of the text already there, is refused', async ({ page }) => {
  await openApp(page);
  await drop(page, 'footer', { text: 'x'.repeat(1_000_000) });
  await expect(status(page)).toContainText(OVERSIZE);
  await expectText(page, QUERY);
});

test('a file dropped while a dialog is open is ignored', async ({ page }) => {
  await openApp(page);
  await page.locator('#btn-settings').click();
  expect((await drop(page, '#settings-dialog', { text: 'other' })).taken).toBe(true);
  expect(await reads(page)).toBe(0);
  await expectText(page, QUERY);
});

test('a link dropped outside the editor is cancelled; form fields still take text', async ({
  page,
}) => {
  await openApp(page);
  const link = { link: 'https://egress-test.invalid/' };
  expect((await drop(page, 'footer', link)).taken).toBe(true);
  await expectText(page, QUERY);
  await page.locator('#btn-settings').click();
  expect((await drop(page, '#opt-printWidth', link)).taken).toBe(false);
});

test('pasting a file that is refused keeps the selected text', async ({ page }) => {
  await openApp(page);
  const paste = (size: number, binary: boolean) =>
    page.locator('.cm-content').evaluate(
      (el, d) => {
        const clipboardData = new DataTransfer();
        const body = d.binary ? new Uint8Array(d.size) : 'x'.repeat(d.size);
        clipboardData.items.add(new File([body], 'image.png', { type: 'image/png' }));
        el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
        );
      },
      { size, binary },
    );
  await page.keyboard.press('ControlOrMeta+A');
  await paste(100, true);
  await expect(status(page)).toContainText("doesn't look like a plain text file");
  await expectText(page, QUERY);
  await paste(FIVE_MB, false);
  await expect(status(page)).toContainText(OVERSIZE);
  await expectText(page, QUERY);
  await paste(5, false);
  await expectText(page, 'xxxxx');
});

// A script-made drop never makes the browser open the file, so this drags a real one through the
// browser's own drag-and-drop code. Unhandled, Chromium opens it in a new tab.
test('a real file dropped outside the editor is not opened by the browser', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'real drags need the Chrome DevTools Protocol');
  await openApp(page);
  const url = page.url();
  const path = testInfo.outputPath('dropped.txt');
  await writeFile(path, '\n| head 5');

  const box = (await page.locator('footer').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', {
      type,
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      data: { items: [], files: [path], dragOperationsMask: 1 },
    });
  }
  // Soft, so that without the guard the checks below still run (and by then the tab has opened).
  await expect.soft(page.locator('.cm-content .cm-line')).toHaveText([QUERY, '| head 5']);
  expect(
    page
      .context()
      .pages()
      .map((p) => p.url()),
  ).toEqual([url]);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__sameDocument)).toBe(true);
});
