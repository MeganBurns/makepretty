// CLAUDE.md §11: tricky SPL inputs produce the right highlight classes; hidden characters are
// flagged; Escape-then-Tab leaves the editor; axe passes in light and dark; no layout shift on
// load. The egress fixture (no outbound requests / no CSP or Trusted Types violations) applies
// to every test automatically via `test` from ../fixtures.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** One of every code point core's hidden-character scan flags (CLAUDE.md §6). */
const ALL_FLAGGED = [
  0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f, 0x061c,
  0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad, 0x00a0, 0x202f, 0x2007, 0x201c, 0x201d, 0x2018,
  0x2019, 0xff5c, 0x2223, 0x01c0, 0x2502, 0xff3b, 0xff3d,
];

async function setEditorText(page: Page, text: string): Promise<void> {
  const content = page.locator('.cm-content');
  await content.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await content.pressSequentially(text);
}

test.describe('tricky inputs get the right highlight classes', () => {
  test('a pipe inside a quoted string stays one STRING token, not structural', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'index=main "error | timeout" | stats count');
    await expect(page.locator('.cm-tok-string')).toHaveText('"error | timeout"');
    await expect(page.locator('.cm-tok-command-generating')).toHaveCount(0); // "search" isn't here
    await expect(page.locator('.cm-tok-command-transforming')).toHaveText('stats');
  });

  test('nested subsearch brackets highlight both search commands', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search index=a [search index=b | fields id] | fields id');
    await expect(page.locator('.cm-tok-command-generating')).toHaveCount(2);
    await expect(page.locator('.cm-tok-punct')).toHaveCount(2); // the [ and ]
    await expect(page.locator('.cm-tok-command-streaming')).toHaveCount(2); // both "fields"
  });

  test('a single-backtick macro, including comment(), gets the macro class', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search `my_macro` `comment("note")` | stats count');
    await expect(page.locator('.cm-tok-macro')).toHaveCount(2);
    await expect(page.locator('.cm-tok-macro').first()).toHaveText('`my_macro`');
    await expect(page.locator('.cm-tok-command-generating')).toHaveText('search');
  });

  test('dashboard tokens are flagged and never fused with a preceding key', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search earliest=$time.earliest$ index=$form.idx$');
    const placeholders = page.locator('.cm-tok-placeholder');
    await expect(placeholders).toHaveCount(2);
    await expect(placeholders.first()).toHaveText('$time.earliest$');
    await expect(placeholders.last()).toHaveText('$form.idx$');
  });

  test('an unclosed string typed across multiple lines is one token to end of input', async ({
    page,
  }) => {
    await page.goto('./');
    await setEditorText(page, 'search title="unterminated\nsecond line\nthird line');
    // tokenize() produces one STRING token running to EOF, but CM6 renders a multi-line mark
    // decoration as one <span> per visual line — so three spans is the correct rendering of one
    // logical token, not three separate strings. Checking the lexer's own view of this is
    // packages/core/src/lexer.test.ts's job; here we only need the *highlighting* to agree line by
    // line, with nothing in between classified as something else (e.g. a second STRING start).
    const unclosed = page.locator('.cm-tok-string');
    await expect(unclosed).toHaveCount(3);
    expect((await unclosed.allTextContents()).join('\n')).toBe(
      '"unterminated\nsecond line\nthird line',
    );
  });
});

test.describe('hidden characters', () => {
  test('a zero-width space is flagged with a label, text is unchanged', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search a​b');
    const flagged = page.locator('.cm-hidden-char');
    await expect(flagged).toHaveCount(1);
    await expect(flagged).toHaveAttribute('title', /Zero-width space/);
    await expect(flagged).toHaveAttribute('aria-label', 'Zero-width space (U+200B)');
    await expect(page.locator('.cm-content')).toHaveText('search a​b');
  });

  test('hovering a flagged character shows a tooltip matching its aria-label', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search a \uFF5C stats count');
    const expected = 'Full-width vertical line (looks like a pipe) (U+FF5C)';
    const flagged = page.locator('.cm-hidden-char');
    await expect(flagged).toHaveCount(1);
    // The accessible path (title/aria-label) and the visual tooltip must say the same thing.
    await expect(flagged).toHaveAttribute('aria-label', expected);
    await expect(flagged).toHaveAttribute('title', expected);
    await flagged.hover();
    const tooltip = page.locator('.cm-tooltip .cm-hidden-char-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText(expected, { useInnerText: true });
  });

  test('a zero-width character can be hovered too', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search a\u200Bb');
    await page.locator('.cm-hidden-char').hover();
    await expect(page.locator('.cm-tooltip .cm-hidden-char-tooltip')).toHaveText(
      'Zero-width space (U+200B)',
      { useInnerText: true },
    );
  });

  test('every flagged character has a visible mark (width > 0)', async ({ page }) => {
    await page.goto('./');
    const chars = ALL_FLAGGED.map((cp) => String.fromCodePoint(cp));
    const content = page.locator('.cm-content');
    await content.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(`search ${chars.join('x')} x`);
    const flagged = page.locator('.cm-hidden-char');
    await expect(flagged).toHaveCount(chars.length);
    for (const [i, box] of (
      await flagged.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))
    ).entries()) {
      expect(box, `mark for U+${ALL_FLAGGED[i]?.toString(16)}`).toBeGreaterThan(0);
    }
  });

  test('the label is reachable by keyboard: the tooltip opens with the cursor next to a mark', async ({
    page,
  }) => {
    await page.goto('./');
    await setEditorText(page, 'ab\u200Bcd');
    // A cursor tooltip is the .cm-tooltip element itself (a hover one sits inside a wrapper).
    const tooltip = page.locator('.cm-hidden-char-tooltip');
    await page.keyboard.press('ControlOrMeta+Home');
    await expect(tooltip).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight'); // just before the zero-width space
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText('Zero-width space (U+200B)', { useInnerText: true });
    await page.keyboard.press('ArrowRight'); // just after it
    await expect(tooltip).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(tooltip).toHaveCount(0);
    await expect(page.locator('.cm-content')).toHaveText('ab\u200Bcd');
  });

  test('a bidi override does not reorder the text around it', async ({ page }) => {
    await page.goto('./');
    // Letters that appear nowhere else on the line, so each one is measured once.
    await setEditorText(page, 'search wx\u202Eyz | stats count');
    await expect(page.locator('.cm-hidden-char-invisible')).toHaveCount(1);
    // Left edge of each letter as drawn: logical order must be left-to-right order.
    const lefts = await page
      .locator('.cm-line')
      .first()
      .evaluate((line) => {
        const out: Record<string, number> = {};
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent ?? '';
          for (let i = 0; i < text.length; i++) {
            const ch = text[i] ?? '';
            if (!'wxyz|'.includes(ch) || ch in out) continue;
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            out[ch] = range.getBoundingClientRect().left;
          }
        }
        return out;
      });
    const order = ['w', 'x', 'y', 'z', '|'].map((ch) => lefts[ch] ?? NaN);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(new Set(order).size).toBe(order.length);
  });

  test('a bidi override character is flagged', async ({ page }) => {
    await page.goto('./');
    await setEditorText(page, 'search a‮b');
    await expect(page.locator('.cm-hidden-char')).toHaveAttribute('title', /bidi/i);
  });
});

test.describe('keyboard accessibility', () => {
  test('Escape then Tab moves focus out of the editor (CM6 Tab-trap escape hatch)', async ({
    page,
  }) => {
    await page.goto('./');
    const content = page.locator('.cm-content');
    await content.click();
    await expect(content).toBeFocused();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    const focusLeftEditor = await page.evaluate(
      () => document.activeElement?.closest('#editor') == null,
    );
    expect(focusLeftEditor).toBe(true);
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no accessibility violations with a highlighted query (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('./');
    await setEditorText(
      page,
      'search index=main "error | timeout" earliest=$time.earliest$ | stats count by host',
    );
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
}

test('mounting the editor causes no layout shift', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) {
        (window as unknown as { __cls: number }).__cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await setEditorText(page, 'search index=main | stats count');
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls).toBeLessThan(0.01);
});
