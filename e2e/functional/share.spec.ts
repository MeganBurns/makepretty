// Step 3.3 (CLAUDE.md §6, §9, §10): versioned share links. A link opens its search as editor text
// only; a bad link gives a fixed message and leaves the page usable; hidden characters get a banner;
// Share copies a link that round-trips, with an optional redaction. The URL fragment never reaches
// the network (request URLs or Referer). The egress fixture also fails every test on outbound
// requests, security-policy violations and console errors.
// Links are written with lz-string itself (a devDependency), so these also prove that links made by
// any lz-string v1 writer open here.
import AxeBuilder from '@axe-core/playwright';
import type { Page, Request } from '@playwright/test';
import LZString from 'lz-string';
import { expect, test } from '../fixtures.ts';
import { pasteText } from '../paste.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SETTINGS_KEY = 'makepretty:settings';

const v1 = (payload: unknown): string =>
  `#v1:${LZString.compressToEncodedURIComponent(JSON.stringify(payload))}`;

async function open(page: Page, hash = ''): Promise<void> {
  await page.goto(`./${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
}

async function editorText(page: Page): Promise<string> {
  if ((await page.locator('.cm-content .cm-placeholder').count()) > 0) return '';
  const lines = await page.locator('.cm-content .cm-line').allTextContents();
  return lines.join('\n');
}

/** Records every request with its headers, to prove the fragment never leaves the page. */
function recordRequests(page: Page): { url: string; headers: Promise<Record<string, string>> }[] {
  const seen: { url: string; headers: Promise<Record<string, string>> }[] = [];
  page.context().on('request', (req: Request) => {
    seen.push({ url: req.url(), headers: req.allHeaders() });
  });
  return seen;
}

/** Watches for scripts (other than the app's own bundle) or on* attributes added anywhere. */
async function watchInjection(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __injected: string[] };
    w.__injected = [];
    const seen = new WeakSet<Element>();
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && r.attributeName?.toLowerCase().startsWith('on')) {
          w.__injected.push(`attr ${r.attributeName}`);
        }
        for (const node of r.addedNodes) {
          if (!(node instanceof Element)) continue;
          const scripts = node.tagName === 'SCRIPT' ? [node] : [...node.querySelectorAll('script')];
          for (const script of scripts) {
            if (seen.has(script)) continue;
            seen.add(script);
            // The page's own bundle (parsed from index.html) is the only script allowed.
            const src = script.getAttribute('src') ?? '';
            const own = /^\/(.+\/)?assets\/[\w-]+\.js$/.test(src) && script.textContent === '';
            if (!own) w.__injected.push(`script ${src || 'inline'}`);
          }
        }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
}

const injected = (page: Page) =>
  page.evaluate(() => (window as unknown as { __injected: string[] }).__injected);

const status = (page: Page) => page.locator('#status');

test('a share link opens its search, as text only, with no fragment sent anywhere', async ({
  page,
}) => {
  const text =
    'index=web "<script>alert(1)</script>" | eval x="<img src=x onerror=alert(1)>"\n| stats count by host';
  const hash = v1({ t: text });
  const requests = recordRequests(page);
  await watchInjection(page);
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    void d.dismiss();
  });

  await open(page, hash);
  await expect.poll(() => editorText(page)).toBe(text);
  await expect(status(page)).toContainText('Opened a shared search');
  await expect(page.locator('#link-banner')).toBeHidden();
  expect(page.url(), 'the link is removed from the address bar').not.toContain('#');
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect(status(page)).toContainText(/Formatted|Already formatted/);

  expect(dialogs).toBe(0);
  expect(await injected(page)).toEqual([]);
  expect(requests.length).toBeGreaterThan(0);
  const payload = hash.slice(4, 24);
  for (const r of requests) {
    expect(r.url).not.toContain('#');
    expect(r.url).not.toContain(payload);
    const headers = await r.headers;
    expect(headers.referer ?? '').not.toContain('#');
    expect(headers.referer ?? '').not.toContain(payload);
  }
});

test('one undo after opening a link never brings back the example', async ({ page }) => {
  await open(page, v1({ t: 'index=shared' }));
  await expect.poll(() => editorText(page)).toBe('index=shared');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+Z');
  expect(await editorText(page)).toBe('index=shared');
});

for (const [name, hash, expected] of [
  ['garbage', '#v1:!!!not-a-link!!!', 'damaged or incomplete'],
  [
    'truncated',
    v1({ t: 'index=web | stats count by host, source' }).slice(0, -6),
    'damaged or incomplete',
  ],
  ['unknown version', '#v9:abc', 'newer version'],
  ['wrong shape', v1({ text: 'index=web' }), 'damaged or incomplete'],
  ['oversized', v1({ t: 'x'.repeat(200_000) }), 'more than 100 KB'],
] as const) {
  test(`a ${name} link shows a message and leaves the page usable`, async ({ page }) => {
    await open(page, hash);
    await expect(status(page)).toContainText(expected);
    await expect(status(page)).toHaveClass(/status-error/);
    await expect(status(page)).toContainText('ready to use');
    expect(page.url(), 'a bad link is removed from the address bar too').not.toContain('#');
    expect(await status(page).textContent()).not.toContain(hash.slice(1, 12));
    // The example is still there and Format still works.
    expect(await editorText(page)).toContain('|stats');
    await page.getByRole('button', { name: 'Format', exact: true }).click();
    await expect(status(page)).toContainText('Formatted');
  });
}

test('a link with hidden characters shows a banner and marks each one', async ({ page }) => {
  await open(page, v1({ t: 'index=web user="admin‮" | where​ x=1' }));
  const banner = page.locator('#link-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('role', 'alert');
  await expect(banner).toContainText('2 hidden or look-alike characters');
  await expect(banner).toContainText('Right-to-left override');
  await expect(banner).toContainText('Zero-width space');
  await expect(page.locator('.cm-hidden-char')).toHaveCount(2);
  await banner.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toBeHidden();
  await expect(page.locator('.cm-content')).toBeFocused();
});

test('link options apply to this page only, until saved', async ({ page }) => {
  await page.addInitScript(
    ([key]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(key!, JSON.stringify({ v: 1, indent: 4, keywordCase: 'preserve' }));
        sessionStorage.setItem('seeded', '1');
      }
    },
    [SETTINGS_KEY],
  );
  await open(
    page,
    v1({
      t: 'index=web | stats count by host',
      o: { keywordCase: 'upper', indent: 2, __proto__: { x: 1 } },
    }),
  );
  await expect(status(page)).toContainText('this page only');
  await page.getByRole('button', { name: 'Format', exact: true }).click();
  await expect.poll(() => editorText(page)).toBe('index=web\n| stats count BY host');
  const saved = () => page.evaluate((k) => localStorage.getItem(k), SETTINGS_KEY);
  expect(JSON.parse((await saved())!)).toMatchObject({ indent: 4, keywordCase: 'preserve' });

  await page.getByRole('button', { name: 'Settings' }).click();
  const note = page.locator('#link-settings-note');
  await expect(note).toBeVisible();
  await expect(page.getByLabel('Keyword case (by, as, over, where)')).toHaveValue('upper');
  await note.getByRole('button', { name: 'Save as my settings' }).click();
  await expect(note).toBeHidden();
  expect(JSON.parse((await saved())!)).toMatchObject({ indent: 2, keywordCase: 'upper' });
});

test('a link pasted into the address bar later opens too', async ({ page }) => {
  await open(page);
  await page.evaluate(
    (h) => {
      location.hash = h;
    },
    v1({ t: 'index=later' }),
  );
  await expect.poll(() => editorText(page)).toBe('index=later');
  await expect(status(page)).toContainText('Opened a shared search');
  expect(page.url()).not.toContain('#');
  // The text wasn't edited, so nothing asked first.
  await expect(page.locator('#link-confirm')).toBeHidden();
});

test.describe('a later link when the text was edited', () => {
  async function editThenLink(page: Page, text: string): Promise<string> {
    await open(page);
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' | head 1');
    const mine = await editorText(page);
    await page.evaluate(
      (h) => {
        location.hash = h;
      },
      v1({ t: text }),
    );
    await expect(page.locator('#link-confirm')).toBeVisible();
    // Nothing is replaced while the question is open, and the link already left the address bar.
    expect(await editorText(page)).toBe(mine);
    expect(page.url()).not.toContain('#');
    return mine;
  }

  test('asks first; Keep my text leaves the edit in place', async ({ page }) => {
    const mine = await editThenLink(page, 'index=intruder');
    await expect(page.locator('#link-confirm-keep')).toBeFocused();
    await page.locator('#link-confirm-keep').click();
    await expect(page.locator('#link-confirm')).toBeHidden();
    expect(await editorText(page)).toBe(mine);
    await expect(status(page)).toHaveText("Kept your text. The shared search wasn't opened.");
    await expect(page.locator('.cm-content')).toBeFocused();
  });

  test('Escape is the same as Keep my text', async ({ page }) => {
    const mine = await editThenLink(page, 'index=intruder');
    await page.keyboard.press('Escape');
    await expect(page.locator('#link-confirm')).toBeHidden();
    expect(await editorText(page)).toBe(mine);
  });

  test('Replace my text opens the link, and one undo brings the edit back', async ({ page }) => {
    const mine = await editThenLink(page, 'index=later');
    await page.locator('#link-confirm-replace').click();
    await expect.poll(() => editorText(page)).toBe('index=later');
    await expect(status(page)).toContainText('Opened a shared search');
    await page.keyboard.press('ControlOrMeta+Z');
    await expect.poll(() => editorText(page)).toBe(mine);
  });

  test('a newer link while asking replaces the one waiting', async ({ page }) => {
    await editThenLink(page, 'index=first');
    await page.evaluate(
      (h) => {
        location.hash = h;
      },
      v1({ t: 'index=second' }),
    );
    await page.locator('#link-confirm-replace').click();
    await expect.poll(() => editorText(page)).toBe('index=second');
  });

  test('the question has no accessibility violations', async ({ page }) => {
    await editThenLink(page, 'index=later');
    const results = await new AxeBuilder({ page })
      .include('#link-confirm')
      .withTags(WCAG_TAGS)
      .analyze();
    expect(results.violations).toEqual([]);
  });
});

test('a fragment that is not a share link is left in the address bar', async ({ page }) => {
  await open(page, '#section');
  expect(page.url()).toMatch(/#section$/);
});

test.describe('Share button', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'clipboard permissions: Chromium only',
  );
  test.beforeEach(async ({ context, baseURL }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(baseURL!).origin,
    });
  });

  const clipboardText = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

  test('copies a link that round-trips, and never touches the page URL', async ({
    page,
    context,
  }) => {
    const text = 'index=web src=10.1.2.3 user="alice.smith@example.com"\n| stats count by host 😀';
    await open(page);
    await pasteText(page, text);
    await expect.poll(() => editorText(page)).toBe(text);
    const urlBefore = page.url();

    await page.getByRole('button', { name: 'Share' }).click();
    const menu = page.locator('#share-menu');
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('It contains your full search');
    await expect(page.getByRole('button', { name: 'Share' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const link = await clipboardText(page);
    expect(link).toMatch(/#v1:[A-Za-z0-9+$-]+$/);
    expect(page.url()).toBe(urlBefore);

    const second = await context.newPage();
    await open(second, link.slice(link.indexOf('#')));
    await expect.poll(() => editorText(second)).toBe(text);
    await expect(page.locator('#share-long')).toBeHidden();
  });

  test('redact before sharing re-copies a redacted link and lists the changes', async ({
    page,
    context,
  }) => {
    await open(page);
    await pasteText(page, 'index=fw src=10.1.2.3 user="alice.smith@example.com" | stats count');
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByLabel('Redact before sharing (IP addresses and long quoted text)').check();
    const changes = page.locator('#share-changes');
    await expect(changes).toBeVisible();
    await expect(changes.locator('li')).toHaveCount(2);
    await expect(changes).toContainText('10.1.2.3 → 192.0.2.1');
    await expect(page.locator('#share-result')).toContainText('Redacted link copied');
    const link = await clipboardText(page);
    const second = await context.newPage();
    await open(second, link.slice(link.indexOf('#')));
    await expect
      .poll(() => editorText(second))
      .toBe('index=fw src=192.0.2.1 user="REDACTED_1" | stats count');
    // The editor itself is never changed by redaction.
    expect(await editorText(page)).toContain('10.1.2.3');
  });

  test('warns about long links, and refuses an empty editor', async ({ page }) => {
    await open(page);
    let text = '';
    for (let i = 0; i < 4_000; i++) text += String.fromCharCode(0x100 + i);
    await pasteText(page, text);
    await page.getByRole('button', { name: 'Share' }).click();
    await expect(page.locator('#share-long')).toBeVisible();
    await expect(page.locator('#share-long')).toContainText('cut long links short');

    await page.keyboard.press('Escape');
    await pasteText(page, '');
    await page.getByRole('button', { name: 'Share' }).click();
    await expect(status(page)).toContainText('Nothing to share yet');
    await expect(page.locator('#share-menu')).toBeHidden();
  });

  test('share popover and hidden-character banner have no accessibility violations', async ({
    page,
  }) => {
    await open(page, v1({ t: 'index=web src=10.0.0.1 ‮' }));
    await expect(page.locator('#link-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByLabel('Redact before sharing (IP addresses and long quoted text)').check();
    await expect(page.locator('#share-changes')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
});
