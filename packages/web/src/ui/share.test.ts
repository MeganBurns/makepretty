import { DEFAULT_FORMAT_OPTIONS } from '@makepretty/core';
import { describe, expect, it, vi } from 'vitest';
import { decodeShare, LONG_LINK_CHARS } from '../share.js';
import {
  BLOCKED_SHARE_MESSAGE,
  EMPTY_SHARE_MESSAGE,
  longLinkMessage,
  NOTHING_TO_REDACT_MESSAGE,
  SHARED_MESSAGE,
  SHARED_REDACTED_MESSAGE,
  shareFlow,
  TOO_LARGE_SHARE_MESSAGE,
  type ShareEnv,
} from './share.js';

const PAGE = 'https://example.test/app/';
const QUERY = 'index=fw src=10.0.0.1 | stats count by user';

function env(writeText: (text: string) => Promise<void> = () => Promise.resolve()) {
  const spy = vi.fn(writeText);
  const e: ShareEnv = { clipboard: { writeText: spy }, pageUrl: PAGE };
  return { env: e, writeText: spy };
}

const fragment = (link: string | undefined): string => {
  if (!link?.startsWith(PAGE)) throw new Error('link should start with the page address');
  return link.slice(PAGE.length);
};

describe('shareFlow', () => {
  it('copies a link that opens the same search with the same settings', async () => {
    const { env: e, writeText } = env();
    const settings = { ...DEFAULT_FORMAT_OPTIONS, indent: 2 as const };
    const out = await shareFlow(QUERY, settings, false, e);
    expect(out).toMatchObject({ ok: true, message: SHARED_MESSAGE, changes: [], long: false });
    expect(writeText).toHaveBeenCalledWith(out.link);
    expect(decodeShare(fragment(out.link))).toMatchObject({
      kind: 'ok',
      text: QUERY,
      options: { indent: 2 },
    });
  });

  it('redacts when asked, and lists the changes', async () => {
    const { env: e } = env();
    const out = await shareFlow(QUERY, DEFAULT_FORMAT_OPTIONS, true, e);
    expect(out.message).toBe(SHARED_REDACTED_MESSAGE);
    expect(out.changes).toEqual([
      { kind: 'ipv4', original: '10.0.0.1', replacement: '192.0.2.1', count: 1 },
    ]);
    expect(decodeShare(fragment(out.link))).toMatchObject({
      text: 'index=fw src=192.0.2.1 | stats count by user',
    });
    const none = await shareFlow('index=web', DEFAULT_FORMAT_OPTIONS, true, e);
    expect(none.message).toBe(NOTHING_TO_REDACT_MESSAGE);
  });

  it('flags long links', async () => {
    const { env: e } = env();
    // Distinct characters barely compress: about 3.5 link characters each.
    let text = '';
    for (let i = 0; i < LONG_LINK_CHARS / 2; i++) text += String.fromCharCode(0x100 + i);
    const out = await shareFlow(text, DEFAULT_FORMAT_OPTIONS, false, e);
    expect(out.long).toBe(true);
    expect(out.link!.length).toBeGreaterThan(LONG_LINK_CHARS);
    const short = await shareFlow(QUERY, DEFAULT_FORMAT_OPTIONS, false, e);
    expect(short.long).toBe(false);
    expect(longLinkMessage(12345)).toContain('12,345 characters');
  });

  it('refuses empty and oversized searches without touching the clipboard', async () => {
    const { env: e, writeText } = env();
    expect(await shareFlow('  \n', DEFAULT_FORMAT_OPTIONS, false, e)).toMatchObject({
      ok: false,
      message: EMPTY_SHARE_MESSAGE,
    });
    expect(await shareFlow('x'.repeat(200_000), DEFAULT_FORMAT_OPTIONS, false, e)).toMatchObject({
      ok: false,
      message: TOO_LARGE_SHARE_MESSAGE,
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('reports a blocked or missing clipboard', async () => {
    const { env: denied } = env(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    expect(await shareFlow(QUERY, DEFAULT_FORMAT_OPTIONS, false, denied)).toMatchObject({
      ok: false,
      message: BLOCKED_SHARE_MESSAGE,
    });
    expect(
      await shareFlow(QUERY, DEFAULT_FORMAT_OPTIONS, false, {
        clipboard: undefined,
        pageUrl: PAGE,
      }),
    ).toMatchObject({ ok: false, message: BLOCKED_SHARE_MESSAGE });
  });

  it('never reads the clipboard', async () => {
    const read = vi.fn();
    const readText = vi.fn();
    const clipboard = { writeText: () => Promise.resolve(), read, readText };
    await shareFlow(QUERY, DEFAULT_FORMAT_OPTIONS, false, { clipboard, pageUrl: PAGE });
    expect(read).not.toHaveBeenCalled();
    expect(readText).not.toHaveBeenCalled();
  });
});
