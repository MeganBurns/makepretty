import { describe, expect, it } from 'vitest';
import { withBrowser } from './report-link.js';

// The shape build/site-html.ts writes (its test checks BROWSER_LINE matches report-link.ts).
const BROWSER_LINE = 'Browser: (please fill in)';
const href = `https://github.com/owner/repo/issues/new?title=Problem&body=${encodeURIComponent(`What happened?\n\nVersion: v1\n${BROWSER_LINE}`)}`;

describe('withBrowser', () => {
  it('fills in the browser line the build wrote, and changes nothing else', () => {
    const before = new URL(href);
    const after = new URL(withBrowser(href, 'Mozilla/5.0 $& (X11; a=b&c) Firefox/150'));
    expect(before.searchParams.get('body')).toContain(BROWSER_LINE);
    expect(after.searchParams.get('body')).toBe(
      before.searchParams
        .get('body')!
        .split(BROWSER_LINE)
        .join('Browser: Mozilla/5.0 $& (X11; a=b&c) Firefox/150'),
    );
    expect(after.origin + after.pathname).toBe('https://github.com/owner/repo/issues/new');
    expect([...after.searchParams.keys()]).toEqual(['title', 'body']);
  });

  it('caps a huge browser string', () => {
    expect(withBrowser(href, 'x'.repeat(5000)).length).toBeLessThan(href.length + 400);
  });
});
