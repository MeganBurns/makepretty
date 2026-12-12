// Step 3.1 (CLAUDE.md §9, §10): Format / Minify / undo, refusal and empty/oversize messages,
// shortcuts (including a non-Latin layout), settings that persist (and survive tampering), the
// examples menu, keyboard-only use and accessibility. The egress fixture also fails every test on
// outbound requests, security-policy violations and console errors.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures.ts';
import { pasteText } from '../paste.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SETTINGS_KEY = 'makepretty:settings';

async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
}

/** The editor's text (one entry per line). Empty when only the placeholder shows. */
async function editorText(page: Page): Promise<string> {
  if ((await page.locator('.cm-content .cm-placeholder').count()) > 0) return '';
  const lines = await page.locator('.cm-content .cm-line').allTextContents();
  return lines.join('\n');
}

const MESSY = 'index=web   |stats count by host|sort - count';
const FORMATTED = 'index=web\n| stats count by host\n| sort - count';
const status = (page: Page) => page.locator('#status');

test('first load shows a messy example that Format tidies', async ({ page }) => {
  await openApp(page);
  const before = await editorText(page);
  expect(before).toContain('|stats');
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect.poll(() => editorText(page)).not.toBe(before);
  expect((await editorText(page)).split('\n').length).toBeGreaterThan(2);
  await expect(status(page)).toContainText('Formatted');
});

test('Format and Minify buttons; one undo restores the exact original; redo reapplies', async ({
  page,
}) => {
  await openApp(page);
  await pasteText(page, MESSY);
  await expect.poll(() => editorText(page)).toBe(MESSY);

  await page.keyboard.press('ControlOrMeta+Shift+F');
  await expect.poll(() => editorText(page)).toBe(FORMATTED);
  await page.keyboard.press('ControlOrMeta+Z');
  await expect.poll(() => editorText(page)).toBe(MESSY);
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect.poll(() => editorText(page)).toBe(FORMATTED);

  await page.getByRole('button', { name: 'Minify' }).click();
  await expect.poll(() => editorText(page)).toBe('index=web | stats count by host | sort - count');
  await expect(status(page)).toContainText('Minified');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+Z');
  await expect.poll(() => editorText(page)).toBe(FORMATTED);
});

test('Format keeps the cursor on the same token', async ({ page }) => {
  await openApp(page);
  await pasteText(page, MESSY);
  await page.keyboard.press('ControlOrMeta+Home');
  const offset = MESSY.indexOf('host') + 2;
  for (let i = 0; i < offset; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ControlOrMeta+Shift+F');
  await expect.poll(() => editorText(page)).toBe(FORMATTED);
  await page.keyboard.type('Z');
  await expect.poll(() => editorText(page)).toContain('by hoZst');
});

test('the Format shortcut works on a non-Latin layout (Cyrillic ф on the F key)', async ({
  page,
}) => {
  await openApp(page);
  await pasteText(page, MESSY);
  await page.locator('.cm-content').evaluate((el) => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Ф',
        code: 'KeyF',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect.poll(() => editorText(page)).toBe(FORMATTED);
});

test('a refused format shows the diagnostic, leaves the text, and can point at the problem', async ({
  page,
}) => {
  await openApp(page);
  const bad = 'index=a [search foo';
  await pasteText(page, bad);
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect(status(page)).toContainText("don't balance");
  await expect(status(page)).toContainText('left unchanged');
  expect(await editorText(page)).toBe(bad);
  // Never quotes the query.
  await expect(status(page)).not.toContainText('search foo');

  await page.getByRole('button', { name: 'Show where' }).click();
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.keyboard.type('X'); // replaces the selected "["
  await expect.poll(() => editorText(page)).toBe('index=a Xsearch foo');
  await expect(status(page)).toHaveText(''); // stale message cleared on edit
});

test('empty editor: Format explains what to do', async ({ page }) => {
  await openApp(page);
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await expect(page.locator('.cm-placeholder')).toBeVisible();
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect(status(page)).toContainText('Nothing to format');
});

test('input over 1 MB is rejected with a message', async ({ page }) => {
  await openApp(page);
  await pasteText(page, MESSY);
  await pasteText(page, 'x'.repeat(1_000_001));
  await expect(status(page)).toContainText('about 1 MB');
  expect(await editorText(page)).toBe(MESSY);
});

test('Format output over 1 MB is not applied, with a message', async ({ page }) => {
  test.setTimeout(60_000);
  await openApp(page);
  // About 900 000 characters that formatting roughly doubles (a newline and a space per pipe).
  const big = 'a|'.repeat(450_000);
  await pasteText(page, big);
  await page.locator('#btn-format').click();
  await expect(status(page)).toHaveText(
    "The result would be longer than 1,000,000 characters (about 1 MB), the most this page handles, so it wasn't applied. Your text was left unchanged.",
    { timeout: 30_000 },
  );
  // The text is still the paste: Minify (which only shrinks) still works on it.
  await page.locator('#btn-minify').click();
  await expect(status(page)).not.toContainText('longer than');
});

test('? opens the shortcut sheet outside the editor, types ? inside it, Escape closes', async ({
  page,
}) => {
  await openApp(page);
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });

  await pasteText(page, 'a');
  await page.keyboard.press('Shift+Slash');
  await expect(dialog).toBeHidden();
  await expect.poll(() => editorText(page)).toBe('a?');

  await page.getByRole('button', { name: 'Minify' }).focus();
  await page.keyboard.press('Shift+Slash');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Minify' })).toBeFocused();

  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('settings persist across reloads, change Format output, and never store the query', async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  await drawer.getByLabel('2 spaces').check();
  await drawer.getByLabel('Keyword case (by, as, over, where)').selectOption('upper');
  await drawer.getByLabel('Line width (20–1000)').fill('5');
  await drawer.getByLabel('Line width (20–1000)').press('Tab');
  await expect(drawer.getByLabel('Line width (20–1000)')).toHaveValue('20'); // clamped
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toBeHidden();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(drawer.getByLabel('2 spaces')).toBeChecked();
  await expect(drawer.getByLabel('Keyword case (by, as, over, where)')).toHaveValue('upper');
  await page.keyboard.press('Escape');

  await pasteText(
    page,
    'index=a | search [| inputlookup u.csv | fields user] | stats count by user',
  );
  await page.keyboard.press('ControlOrMeta+Shift+F');
  await expect.poll(() => editorText(page)).toContain('\n  [ | inputlookup u.csv');
  expect(await editorText(page)).toContain('\n  BY user'); // width 20 breaks before BY

  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toContain('inputlookup');
  expect(stored).not.toContain('index=');
  expect(Object.keys(JSON.parse(stored) as object)).toEqual([SETTINGS_KEY]);

  // Reset goes back to defaults (and saves that).
  await page.getByRole('button', { name: 'Settings' }).click();
  await drawer.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(drawer.getByLabel('4 spaces')).toBeChecked();
});

for (const [name, value] of [
  ['garbage', '<img src=x onerror=alert(1)>'],
  ['a prototype-pollution payload', '{"v":1,"__proto__":{"indent":2},"constructor":{"x":1}}'],
  ['wrong types', '{"v":1,"indent":"2","printWidth":"wide","keywordCase":["upper"]}'],
] as const) {
  test(`tampered settings in storage (${name}) load as defaults`, async ({ page }) => {
    await page.addInitScript(
      ([key, v]) => {
        localStorage.setItem(key, v);
      },
      [SETTINGS_KEY, value] as const,
    );
    await openApp(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    const drawer = page.getByRole('dialog', { name: 'Settings' });
    await expect(drawer.getByLabel('4 spaces')).toBeChecked();
    await expect(drawer.getByLabel('Line width (20–1000)')).toHaveValue('100');
    expect(await page.evaluate(() => (Object.prototype as Record<string, unknown>).indent)).toBe(
      undefined,
    );
  });
}

test('the examples menu loads an example (undoable) and works from the keyboard', async ({
  page,
}) => {
  await openApp(page);
  await pasteText(page, MESSY);
  await page.getByRole('button', { name: 'Examples' }).focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('#examples-menu');
  await expect(menu).toBeVisible();
  const items = menu.getByRole('button');
  await expect(items).toHaveCount(4);
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect.poll(() => editorText(page)).toContain('index=app_logs');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect.poll(() => editorText(page)).toBe(MESSY);
});

test('keyboard only: Tab to Settings, change a value, Escape returns focus', async ({ page }) => {
  await openApp(page);
  const settings = page.getByRole('button', { name: 'Settings' });
  for (
    let i = 0;
    i < 12 && !(await settings.evaluate((el) => el === document.activeElement));
    i++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(settings).toBeFocused();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  await expect(drawer).toBeVisible();
  await drawer.getByLabel('Break long lists one item per line').focus();
  await page.keyboard.press('Space');
  await expect(drawer.getByLabel('Break long lists one item per line')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(settings).toBeFocused();
  const saved = await page.evaluate((k) => localStorage.getItem(k), SETTINGS_KEY);
  expect(JSON.parse(saved ?? '{}')).toMatchObject({ breakLongLists: false });
});

test('no horizontal overflow at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: 'Format', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no accessibility violations in toolbar states (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openApp(page);
    const axe = async (): Promise<void> => {
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations).toEqual([]);
    };
    await axe(); // first load

    await pasteText(page, 'index=a [search foo');
    await page.getByRole('button', { name: 'Format', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Show where' })).toBeVisible();
    await axe(); // refusal shown

    await page.getByRole('button', { name: 'Examples' }).click();
    await expect(page.locator('#examples-menu')).toBeVisible();
    await axe();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    await axe();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await axe();
  });
}
