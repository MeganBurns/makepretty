// CLAUDE.md §6 Privacy: the query never leaves the page or gets stored. A query with a unique marker
// goes through everything the app can do, then every request and every kind of storage is searched
// for it, as written and as the encoded share link. (Our own "no outbound requests" fixture and the
// guard also apply to every test in this suite.)
import type { BrowserContext } from '@playwright/test';
import {
  clearClipboard,
  copiedText,
  editorText,
  expect,
  openApp,
  press,
  setText,
  status,
  storedData,
  test,
  v1,
} from './harness.ts';

test.skip(({ browserName }) => browserName !== 'chromium', 'clipboard permissions: Chromium only');

const MARK = 'zqPRIVATEMARKER';
const QUERY = `index=web user="${MARK}-in-a-long-quoted-literal" src=10.1.2.3 |stats count by ${MARK}`;

/** Everything in every request: address, headers and body. */
function recordRequests(context: BrowserContext): () => Promise<string[]> {
  const seen: Promise<string>[] = [];
  context.on('request', (req) => {
    seen.push(
      req
        .allHeaders()
        .catch(() => req.headers())
        .then((headers) => `${req.url()}\n${JSON.stringify(headers)}\n${req.postData() ?? ''}`),
    );
  });
  return () => Promise.all(seen);
}

/** A distinctive slice of an encoded link. Its start is the same for every link, so skip that. */
function slice(link: string): string {
  const payload = link.slice(link.indexOf(':', link.indexOf('#')) + 1);
  expect(payload.length).toBeGreaterThan(60);
  return payload.slice(20, 44);
}

test('a query used with every feature is never stored or sent', async ({
  page,
  context,
  guard,
}) => {
  const requests = recordRequests(context);
  await openApp(page);
  const title = await page.title();

  await setText(page, { 'text/plain': QUERY });
  await press(page, 'btn-format');
  await expect(status(page)).toContainText('Formatted');
  await press(page, 'btn-minify');
  await expect(status(page)).toContainText('Minified');
  for (const id of ['btn-copy', 'btn-copy-html', 'btn-copy-markdown']) {
    await clearClipboard(page);
    await press(page, id);
    expect(await copiedText(page)).toContain(MARK);
  }

  const needles = [MARK];
  await clearClipboard(page);
  await press(page, 'btn-share');
  needles.push(slice(await copiedText(page)));
  await clearClipboard(page);
  await press(page, 'share-redact');
  needles.push(slice(await copiedText(page)));
  await page.keyboard.press('Escape');

  // Changing a setting writes to local storage: it must hold the settings and nothing else.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('2 spaces').check();
  await page.keyboard.press('Escape');
  // A refused format reports a problem without quoting the query.
  await setText(page, { 'text/plain': `${QUERY} [` });
  await press(page, 'btn-format');
  await expect(status(page)).toContainText('Not formatted');
  await expect(status(page)).not.toContainText(MARK);

  const check = async (when: string): Promise<void> => {
    const stored = await storedData(page);
    const sent = await requests();
    for (const needle of needles) {
      expect(stored, when).not.toContain(needle);
      expect(sent.join('\n'), when).not.toContain(needle);
    }
    expect(sent.length).toBeGreaterThan(0);
    expect(await page.title(), when).toBe(title);
  };
  expect(await storedData(page), 'the settings were saved').toContain('makepretty:settings');
  await check('after using every feature');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
  expect(await editorText(page), 'no autosave by default').not.toContain(MARK);
  await check('after reloading');
  await guard.check(page, 'privacy');
});

for (const [name, hash] of [
  ['a good link', v1({ t: QUERY, o: { indent: 2 } })],
  ['a damaged link', v1({ t: QUERY }).slice(0, -8)],
  ['a link from a newer version', v1({ t: QUERY }).replace('#v1:', '#v9:')],
] as const) {
  test(`${name} is never stored or sent, and leaves the address bar`, async ({
    page,
    context,
    guard,
  }) => {
    const requests = recordRequests(context);
    await openApp(page, hash);
    await expect(status(page)).not.toBeEmpty();
    expect(page.url()).not.toContain('#');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
    expect(await editorText(page)).not.toContain(MARK);
    const stored = await storedData(page);
    const sent = (await requests()).join('\n');
    for (const needle of [MARK, slice(hash)]) {
      expect(stored).not.toContain(needle);
      expect(sent).not.toContain(needle);
    }
    await guard.check(page, name);
  });
}
