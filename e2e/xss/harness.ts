// Shared by the XSS suite (CLAUDE.md §6, §11). `test` adds a guard to the normal e2e fixture: it
// watches every tab for dialogs, script-capable elements, on* attributes, security-policy violations,
// errors, and any request that isn't one of the site's own files. The normal fixture's checks
// (egress.ts) still apply. detectors.spec.ts proves each detector fires.
import type { BrowserContext, Page } from '@playwright/test';
import LZString from 'lz-string';
import { test as base, expect } from '../fixtures.ts';
import { firePaste } from '../paste.ts';
import type { Payload } from './payloads.ts';

export { expect };

export const SETTINGS_KEY = 'makepretty:settings';

export interface Guard {
  /** Everything detected since the last drain, in any tab; clears it. */
  drain(page: Page): Promise<string[]>;
  /** Fails the test (softly, so the other payloads still run) if anything was detected. */
  check(page: Page, label: string): Promise<void>;
}

interface XssWindow {
  __xssReport?: (entry: string) => Promise<void>;
  __copiedHtml?: string | null;
}

/** Runs in every page before any of its scripts. */
function installWatchers(): void {
  const w = window as unknown as XssWindow;
  const report = (entry: string): void => void w.__xssReport?.(entry);
  const FORBIDDEN = new Set(
    'script iframe frame object embed applet svg math base form img video audio'.split(' '),
  );

  const inspectAttribute = (el: Element, name: string): void => {
    const lower = name.toLowerCase();
    const value = (el.getAttribute(name) ?? '').replace(/\s/g, '').toLowerCase();
    if (lower.startsWith('on') || lower === 'srcdoc') {
      report(`attribute ${lower} on <${el.localName}>`);
    } else if (/^(javascript|vbscript|data):/.test(value)) {
      report(`attribute ${lower}=${value.slice(0, 12)} on <${el.localName}>`);
    }
  };
  const inspect = (el: Element): void => {
    for (const name of el.getAttributeNames()) inspectAttribute(el, name);
    if (!FORBIDDEN.has(el.localName)) return;
    // Two expected elements: the app's own bundle, and CodeMirror's cursor helper next to widgets.
    if (el.localName === 'script') {
      const src = el.getAttribute('src') ?? '';
      if (/^\/(.+\/)?assets\/[\w-]+\.js$/.test(src) && el.textContent === '') return;
    }
    if (el.localName === 'img' && el.className === 'cm-widgetBuffer' && !el.hasAttribute('src')) {
      return;
    }
    report(`element <${el.localName}>`);
  };
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes' && r.attributeName !== null) {
        inspectAttribute(r.target as Element, r.attributeName);
      }
      for (const node of r.addedNodes) {
        if (!(node instanceof Element)) continue;
        inspect(node);
        for (const child of node.querySelectorAll('*')) inspect(child);
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true });

  document.addEventListener('securitypolicyviolation', (e) => {
    report(`policy violation: ${e.effectiveDirective} blocked ${e.blockedURI}`);
  });

  // Keeps the HTML exactly as the app wrote it: Chromium sanitises HTML on its way through the
  // clipboard, which would hide an escaping bug.
  const Real = window.ClipboardItem as typeof ClipboardItem | undefined;
  if (Real) {
    window.ClipboardItem = class extends Real {
      constructor(items: Record<string, string | Blob | PromiseLike<string | Blob>>) {
        super(items);
        const html = items['text/html'];
        if (html instanceof Blob) void html.text().then((h) => (w.__copiedHtml = h));
      }
    };
  }
}

/**
 * Playwright can give tests clipboard access in Chromium only. Elsewhere, what the app copies goes
 * into this stand-in, which the test then reads: the payloads still go through all of the app's own
 * copying code, just not through the browser's clipboard.
 */
function installClipboardStandIn(): void {
  let held: Record<string, Blob> = {};
  const text = (value: string): Blob => new Blob([value], { type: 'text/plain' });
  const item = (): { types: string[]; getType: (type: string) => Promise<Blob> } => {
    const now = held;
    return {
      types: Object.keys(now),
      getType: (type) => Promise.resolve(now[type]!),
    };
  };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (value: string) => {
        held = { 'text/plain': text(value) };
        return Promise.resolve();
      },
      readText: () => (held['text/plain'] ?? text('')).text(),
      write: async ([first]: ClipboardItem[]) => {
        const next: Record<string, Blob> = {};
        for (const type of first!.types) next[type] = await first!.getType(type);
        held = next;
      },
      read: () => Promise.resolve([item()]),
    },
  });
}

/** The icons and manifest named in the page's <head>: which of them a browser fetches varies. */
const HEAD_FILES = [
  'favicon.svg',
  'favicon-32.png',
  'apple-touch-icon.png',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
];

/**
 * Requests the site itself makes: the page, its assets and icons, only ever read (GET or HEAD) and
 * never with a query string.
 */
function isOwnRequest(method: string, raw: string, siteURL: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  const url = new URL(raw);
  if (url.protocol === 'about:') return true;
  const site = new URL(siteURL);
  if (url.origin !== site.origin || url.search !== '') return false;
  if (url.pathname === '/favicon.ico') return true; // the browser's own request
  if (!url.pathname.startsWith(site.pathname)) return false;
  const file = url.pathname.slice(site.pathname.length);
  return HEAD_FILES.includes(file) || /^(index\.html|assets\/[\w.-]+)?$/.test(file);
}

export const test = base.extend<{ guard: Guard }>({
  // The default (retain-on-failure) records every step, which takes most of this suite's time with
  // 1 MB documents. A failure names its payload, and CI's one retry records a trace.
  trace: ['on-first-retry', { scope: 'worker' }],
  guard: [
    async ({ context, egress, baseURL, browserName }, use) => {
      const site = baseURL!;
      const found: string[] = [];
      if (browserName === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: new URL(site).origin,
        });
      } else {
        await context.addInitScript(installClipboardStandIn);
      }
      await context.exposeBinding('__xssReport', (_source, entry: string) => {
        found.push(entry);
      });
      await context.addInitScript(installWatchers);
      context.on('dialog', (d) => {
        found.push(`dialog ${d.type()}: ${d.message()}`);
        d.dismiss().catch(() => undefined);
      });
      context.on('weberror', (e) => found.push(`page error: ${e.error().message}`));
      context.on('request', (req) => {
        if (!isOwnRequest(req.method(), req.url(), site))
          found.push(`request ${req.method()} ${req.url()}`);
      });

      // The site never opens a WebSocket. Playwright doesn't report them as requests.
      const watchSockets = (p: Page): void => {
        p.on('websocket', (ws) => found.push(`websocket ${ws.url()}`));
      };
      context.pages().forEach(watchSockets);
      context.on('page', watchSockets);

      const drain = async (page: Page): Promise<string[]> => {
        // Two turns of the event loop, so observers and error handlers have run and reported.
        await page.evaluate(
          () => new Promise<void>((done) => setTimeout(() => setTimeout(done, 0), 0)),
        );
        return [
          ...found.splice(0),
          ...egress.outbound.splice(0).map((s) => `outbound ${s}`),
          ...egress.violations.splice(0).map((s) => `violation ${s}`),
          ...egress.errors.splice(0).map((s) => `error ${s}`),
        ];
      };
      await use({
        drain,
        async check(page, label) {
          expect.soft(await drain(page), `${label}: nothing may be injected or sent`).toEqual([]);
        },
      });
      expect(found, 'XSS detectors').toEqual([]);
    },
    { auto: true },
  ],
});

/** One step per payload. Checks inside should be soft, so one bad payload doesn't hide the others. */
export async function forEachPayload(
  payloads: readonly Payload[],
  body: (payload: Payload) => Promise<void>,
): Promise<void> {
  expect(payloads.length, 'the payload list must not be empty').toBeGreaterThan(0);
  for (const payload of payloads) await test.step(payload.name, () => body(payload));
}

export const status = (page: Page) => page.locator('#status');

export const v1 = (payload: unknown): string =>
  `#v1:${LZString.compressToEncodedURIComponent(JSON.stringify(payload))}`;

/** Opens the app as a fresh document (going straight to another #hash wouldn't reload it). */
export async function openApp(page: Page, hash = ''): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`./${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-app', 'ready');
}

/**
 * Sets the address bar's fragment, as pasting a link would, and fails at once if the browser ignored
 * it. WebKit silently drops fragment changes once a document has made about 200 history changes in
 * a short time (each hash set counts, and so does the app's replaceState when it reads a link), so a
 * loop of links needs a fresh document (openApp) every so often.
 */
export async function goToHash(page: Page, hash: string): Promise<void> {
  const took = await page.evaluate((h) => {
    const before = location.href;
    location.hash = h;
    return location.href !== before;
  }, hash);
  expect(took, 'the browser ignored the fragment change: open a fresh document first').toBe(true);
}

/** Clicks without moving the mouse, whatever menu is open. */
export const press = (page: Page, id: string): Promise<void> =>
  page.locator(`#${id}`).evaluate((el: HTMLElement) => el.click());

const SENTINEL = 'sentinel: nothing was copied';

export const clearClipboard = (page: Page): Promise<void> =>
  page.evaluate((s) => navigator.clipboard.writeText(s), SENTINEL);

/** Waits for a copy to land after clearClipboard(), and returns it. */
export async function copiedText(page: Page): Promise<string> {
  // Polls in the page: much faster than a round trip per try, and it runs for every payload.
  return page.evaluate(async (sentinel) => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const text = await navigator.clipboard.readText();
      if (text !== sentinel) return text;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('nothing was copied within 10 seconds');
  }, SENTINEL);
}

/**
 * The whole document, through the app's Copy button. Reading the DOM can't do this: CodeMirror only
 * renders the lines near the viewport.
 */
export async function editorText(page: Page): Promise<string> {
  await clearClipboard(page);
  await press(page, 'btn-copy');
  return copiedText(page);
}

/** Like expect.soft().toBe(), but a 1 MB mismatch doesn't print 1 MB. */
export function expectSameText(actual: string | null, expected: string, label: string): void {
  if (actual === expected) return;
  const a = actual ?? '(nothing)';
  let at = 0;
  while (at < a.length && at < expected.length && a[at] === expected[at]) at++;
  const near = (s: string): string =>
    `${s.length} chars, from ${at}: ${JSON.stringify(s.slice(at, at + 80))}`;
  expect.soft(near(a), `${label}: text differs`).toBe(near(expected));
}

export async function selectAll(page: Page): Promise<void> {
  await page.locator('.cm-content').focus();
  await page.keyboard.press('ControlOrMeta+A');
}

export async function clearEditor(page: Page): Promise<void> {
  await selectAll(page);
  await page.keyboard.press('Delete');
  await expect(page.locator('.cm-placeholder')).toBeVisible();
}

/** Replaces the editor text with a script-made paste: quick, for tests about something else. */
export async function setText(page: Page, flavours: Record<string, string>): Promise<void> {
  await selectAll(page);
  await firePaste(page.locator('.cm-content'), { flavours });
}

/** A second tab, for a hostile page to copy from or for rendering copied HTML. */
export async function blankTab(context: BrowserContext): Promise<Page> {
  const tab = await context.newPage();
  await tab.route(/^https?:/, (route) => route.abort());
  return tab;
}

/**
 * Renders `html` for real, as a mail client would, in a tab with no security policy: an escaping
 * bug would run. Returns the <pre>'s text and everything other than plainly styled <pre>/<span>.
 */
export async function renderLive(
  tab: Page,
  html: string,
): Promise<{ text: string | null; unexpected: string[] }> {
  await tab.setContent(html);
  return tab.evaluate(() => {
    const unexpected: string[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (!['pre', 'span'].includes(el.localName)) unexpected.push(`<${el.localName}>`);
      for (const { name, value } of el.attributes) {
        if (name !== 'style' || /url|expression|import|[<>]/i.test(value)) {
          unexpected.push(`${name}="${value}"`);
        }
      }
    }
    // Text may only be inside the one <pre>, and markup may not have become a comment.
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.COMMENT_NODE) unexpected.push('comment');
      else if (!node.parentElement?.closest('pre') && node.textContent?.trim()) {
        unexpected.push('text outside <pre>');
      }
    }
    const pres = document.querySelectorAll('pre');
    if (pres.length !== 1) unexpected.push(`${pres.length} <pre> elements`);
    return { text: pres[0]?.textContent ?? null, unexpected };
  });
}

/** Everywhere a page can keep data, as text, for checking that the query isn't in any of it. */
export async function storedData(page: Page): Promise<string> {
  const inPage = await page.evaluate(async () => {
    const databases = (await indexedDB.databases()).map((d) => d.name);
    return JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
      databases,
      caches: await caches.keys(),
      cookie: document.cookie,
      title: document.title,
      historyState: history.state as unknown,
      windowName: window.name,
      url: location.href,
    });
  });
  return `${inPage} cookies=${JSON.stringify(await page.context().cookies())}`;
}
