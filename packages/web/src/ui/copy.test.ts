import { describe, expect, it, vi } from 'vitest';
import { toHtml, toMarkdown } from '../copy-formats.js';
import {
  BLOCKED_COPY_MESSAGE,
  EMPTY_COPY_MESSAGE,
  NO_HTML_COPY_MESSAGE,
  copyAs,
  type ClipboardEnv,
} from './copy.js';

const QUERY = 'index=web ```note``` | stats count by `host_macro`';

class FakeItem {
  constructor(readonly items: Record<string, Blob>) {}
}

function fakeEnv(overrides: Partial<Pick<Clipboard, 'writeText' | 'write'>> = {}) {
  const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>(() => Promise.resolve());
  const env: ClipboardEnv = {
    clipboard: { writeText, write, ...overrides },
    ClipboardItem: FakeItem as unknown as ClipboardEnv['ClipboardItem'],
  };
  return { env, clipboard: { writeText, write } };
}

describe('copyAs', () => {
  it('copies plain text exactly, and names the format', async () => {
    const { env, clipboard } = fakeEnv();
    expect(await copyAs('text', QUERY, env)).toEqual({ ok: true, message: 'Copied ✓ (text)' });
    expect(clipboard.writeText).toHaveBeenCalledWith(QUERY);
  });

  it('copies Markdown with a fence longer than the query’s backtick runs', async () => {
    const { env, clipboard } = fakeEnv();
    expect(await copyAs('markdown', QUERY, env)).toEqual({
      ok: true,
      message: 'Copied ✓ (Markdown)',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith(toMarkdown(QUERY));
  });

  it('copies HTML and plain text together in one clipboard item', async () => {
    const { env, clipboard } = fakeEnv();
    expect(await copyAs('html', QUERY, env)).toEqual({ ok: true, message: 'Copied ✓ (HTML)' });
    const [items] = clipboard.write.mock.calls[0]!;
    const item = items[0] as unknown as FakeItem;
    expect(Object.keys(item.items).sort()).toEqual(['text/html', 'text/plain']);
    expect(await item.items['text/html']!.text()).toBe(toHtml(QUERY));
    expect(item.items['text/html']!.type).toBe('text/html');
    expect(await item.items['text/plain']!.text()).toBe(QUERY);
  });

  it('says there is nothing to copy when the editor is empty, without touching the clipboard', async () => {
    const { env, clipboard } = fakeEnv();
    expect(await copyAs('text', '', env)).toEqual({ ok: false, message: EMPTY_COPY_MESSAGE });
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('explains how to copy by hand when the clipboard API is missing', async () => {
    const env: ClipboardEnv = { clipboard: undefined, ClipboardItem: undefined };
    expect(await copyAs('text', QUERY, env)).toEqual({ ok: false, message: BLOCKED_COPY_MESSAGE });
    expect(await copyAs('markdown', QUERY, env)).toEqual({
      ok: false,
      message: BLOCKED_COPY_MESSAGE,
    });
    expect(await copyAs('html', QUERY, env)).toEqual({ ok: false, message: NO_HTML_COPY_MESSAGE });
  });

  it('reports HTML as unavailable when ClipboardItem is missing', async () => {
    const { env } = fakeEnv();
    const noItem: ClipboardEnv = { ...env, ClipboardItem: undefined };
    expect(await copyAs('html', QUERY, noItem)).toEqual({
      ok: false,
      message: NO_HTML_COPY_MESSAGE,
    });
  });

  it('turns a rejected write (permission denied) into the fallback message', async () => {
    const denied = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    const { env } = fakeEnv({ writeText: denied, write: denied });
    expect(await copyAs('text', QUERY, env)).toEqual({ ok: false, message: BLOCKED_COPY_MESSAGE });
    expect(await copyAs('html', QUERY, env)).toEqual({ ok: false, message: BLOCKED_COPY_MESSAGE });
  });

  it('never reads the clipboard', async () => {
    const read = vi.fn();
    const readText = vi.fn();
    const { env } = fakeEnv();
    const spied: ClipboardEnv = {
      ...env,
      clipboard: Object.assign(env.clipboard!, { read, readText }),
    };
    for (const f of ['text', 'html', 'markdown'] as const) await copyAs(f, QUERY, spied);
    expect(read).not.toHaveBeenCalled();
    expect(readText).not.toHaveBeenCalled();
  });
});
