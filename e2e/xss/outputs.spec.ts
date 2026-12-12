// Every XSS payload through every place text comes out (CLAUDE.md §6 "Places text is output").
// Every input route ends in the same editor document (inputs.spec.ts), so each payload goes
// through each output once.
import type { Page } from '@playwright/test';
import { findHiddenChars } from '../../packages/core/src/hidden-chars.ts';
import {
  blankTab,
  clearClipboard,
  copiedText,
  editorText,
  expect,
  expectSameText,
  forEachPayload,
  openApp,
  press,
  renderLive,
  selectAll,
  setText,
  status,
  test,
} from './harness.ts';
import { fitsInLink, PAYLOAD_GROUPS, PAYLOADS } from './payloads.ts';

test.beforeEach(() => test.setTimeout(90_000));

/** The only things the status line may say after Format or Minify: fixed text, never the query. */
const FIXED_STATUS =
  /^(Formatted\. Press Ctrl\+Z \(⌘Z on a Mac\) to undo\.|Minified\. Press Ctrl\+Z \(⌘Z on a Mac\) to undo\.|Already formatted: nothing changed\.|Already on one line: nothing changed\.|Not formatted: (the brackets or parentheses don't balance, or nesting is too deep|too many problems to format safely)\. Your text was left unchanged\.|Couldn't format safely — please report this query\. Your text was left unchanged\.|The result would be longer than 1,000,000 characters \(about 1 MB\), the most this page handles, so it wasn't applied\. Your text was left unchanged\.)$/;

const isLong = (text: string): boolean => text.length > 5_000;

/** Anything inside the editor beyond the plain elements and attributes CodeMirror uses. */
function unexpectedInEditor(page: Page): Promise<string[]> {
  return page.locator('.cm-content').evaluate((root) => {
    const found: string[] = [];
    for (const el of root.querySelectorAll('*')) {
      const widgetBuffer = el.localName === 'img' && el.className === 'cm-widgetBuffer';
      if (!['div', 'span', 'br'].includes(el.localName) && !widgetBuffer) {
        found.push(`<${el.localName}>`);
      }
      for (const { name, value } of el.attributes) {
        const ok =
          (name === 'class' && /^(cm-[\w-]+ ?)*$/.test(value)) ||
          // Hidden-character labels: our fixed wording, ending in the code point.
          ((name === 'title' || name === 'aria-label') && / \(U\+[0-9A-F]{4,6}\)$/.test(value)) ||
          (widgetBuffer && name === 'aria-hidden') ||
          (name === 'style' && /^height: ?[\d.]+px;?$/.test(value)) || // off-screen gap
          (name === 'contenteditable' && value === 'false');
        if (!ok) found.push(`${el.localName}[${name}="${value.slice(0, 40)}"]`);
      }
    }
    return found;
  });
}

for (const group of PAYLOAD_GROUPS) {
  const payloads = PAYLOADS.filter((p) => p.group === group);

  test(`editor display and status messages: ${group}`, async ({ page, guard }) => {
    await openApp(page);
    await forEachPayload(payloads, async ({ name, text }) => {
      await setText(page, { 'text/plain': text });
      if (!isLong(text)) {
        const lines = await page.locator('.cm-content .cm-line').allTextContents();
        // CodeMirror draws control characters as a visible placeholder; the document keeps them.
        if (!text.includes('\0')) expectSameText(lines.join('\n'), text, name);
        const flags = page.locator('.cm-hidden-char');
        await expect.soft(flags, name).toHaveCount(findHiddenChars(text).length);
      }
      expect.soft(await unexpectedInEditor(page), name).toEqual([]);

      for (const button of ['btn-minify', 'btn-format']) {
        await setText(page, { 'text/plain': text });
        await press(page, button);
        await expect.soft(status(page), `${name}: ${button}`).toHaveText(FIXED_STATUS);
        if (group === 'size' && name.includes('brackets') && button === 'btn-format') {
          await expect.soft(status(page), name).toContainText('Not formatted');
        }
        expect.soft(await unexpectedInEditor(page), `${name}: ${button}`).toEqual([]);
      }
      const showWhere = page.getByRole('button', { name: 'Show where' });
      if (await showWhere.isVisible()) await showWhere.click();
      await guard.check(page, name);
    });
  });

  test(`copy as text and Markdown: ${group}`, async ({ page, guard, browserName }) => {
    await openApp(page);
    await forEachPayload(payloads, async ({ name, text }) => {
      await setText(page, { 'text/plain': text });
      expectSameText(await editorText(page), text, `${name}: Copy`);

      // The browser's own copy needs the real clipboard, which tests can read in Chromium only.
      if (browserName === 'chromium') {
        await clearClipboard(page);
        await selectAll(page);
        await page.keyboard.press('ControlOrMeta+C');
        expectSameText(await copiedText(page), text, `${name}: Ctrl+C`);
      }

      await clearClipboard(page);
      await press(page, 'btn-copy-markdown');
      const markdown = await copiedText(page);
      const fence = /^`{3,}/.exec(markdown)?.[0] ?? '';
      const end = text.endsWith('\n') ? '' : '\n';
      expectSameText(markdown, `${fence}spl\n${text}${end}${fence}\n`, `${name}: Markdown`);
      // Nothing in the query can close the block early.
      expect.soft(text.includes(fence), `${name}: fence appears in the query`).toBe(false);
      await guard.check(page, name);
    });
  });

  test(`copy as HTML, rendered live with no security policy: ${group}`, async ({
    page,
    context,
    guard,
  }) => {
    await openApp(page);
    const tab = await blankTab(context);
    await forEachPayload(payloads, async ({ name, text }) => {
      const expected = text.replaceAll('\0', ''); // HTML can't carry U+0000
      await setText(page, { 'text/plain': text });
      await page.evaluate(() => {
        (window as unknown as { __copiedHtml: string | null }).__copiedHtml = null;
      });
      await page.locator('#status-dismiss').evaluate((el: HTMLElement) => el.click());
      await press(page, 'btn-copy-html');
      await expect(status(page)).toHaveText('Copied ✓ (HTML)');
      const written = await page.waitForFunction(
        () => (window as unknown as { __copiedHtml: string | null }).__copiedHtml,
      );
      const onClipboard = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return (await item!.getType('text/html')).text();
      });
      for (const [source, html] of [
        ['as written by the app', (await written.jsonValue())!],
        ['as read from the clipboard', onClipboard],
      ] as const) {
        // Rendering 1 MB of HTML takes seconds; the app's own output is the one that matters.
        if (text.length >= 1_000_000 && source !== 'as written by the app') continue;
        const label = `${name}, ${source}`;
        const rendered = await renderLive(tab, html);
        expectSameText(rendered.text, expected, label);
        // Chromium's own clipboard sanitiser rewrites styles, so only the app's output is held to
        // the strict rule.
        if (source === 'as written by the app') {
          expect.soft(rendered.unexpected, label).toEqual([]);
        }
        await guard.check(tab, label);
      }
      await guard.check(page, name);
    });
  });

  test(`share link and redaction list: ${group}`, async ({ page, context, guard }) => {
    await openApp(page);
    const other = await context.newPage();
    await forEachPayload(payloads, async (payload) => {
      const { name, text } = payload;
      await setText(page, { 'text/plain': text });
      await clearClipboard(page);
      await press(page, 'btn-share');
      if (!fitsInLink(payload)) {
        await expect.soft(status(page), name).toContainText('too long for a share link');
        await guard.check(page, name);
        return;
      }
      const link = await copiedText(page);
      expect.soft(link, name).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/([\w-]+\/)*#v1:[\w+$-]+$/);
      await openApp(other, link.slice(link.indexOf('#')));
      expectSameText(await editorText(other), text, `${name}: opened from the link`);
      await guard.check(other, `${name}: opened from the link`);

      // The redaction list is the one place outside the editor that shows query text.
      const literal = `"${text.replaceAll('"', "'").replaceAll('\\', '/').padEnd(20, '.')}"`;
      await setText(page, { 'text/plain': `index=a note=${literal}` });
      await press(page, 'btn-share');
      await expect(page.locator('#share-menu')).toBeVisible();
      await press(page, 'share-redact');
      const shown = page.locator('#share-changes li code').first();
      await expect(shown).toBeVisible();
      expectSameText(await shown.textContent(), literal, `${name}: redaction list`);
      expect.soft(await page.locator('#share-menu li code *').count(), name).toBe(0);
      await press(page, 'share-redact'); // off again for the next payload
      await expect(page.locator('#share-changes')).toBeHidden();
      await page.keyboard.press('Escape');
      await guard.check(page, name);
    });
  });
}

test('hidden-character tooltip shows our label only, next to a payload', async ({
  page,
  guard,
}) => {
  await openApp(page);
  await setText(page, { 'text/plain': '<img src=x onerror=alert(1)> ｜ "><script>' });
  await page.locator('.cm-hidden-char').hover();
  const tooltip = page.locator('.cm-hidden-char-tooltip');
  await expect(tooltip).toHaveText('Full-width vertical line (looks like a pipe) (U+FF5C)');
  expect(await tooltip.locator('*').count()).toBe(0);
  await guard.check(page, 'tooltip');
});
