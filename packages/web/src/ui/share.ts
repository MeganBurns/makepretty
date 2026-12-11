// The Share button (CLAUDE.md §6 Privacy, §9, §10). One click builds a #v1: link from the editor text
// and copies it (clipboard access is write-only), then a popover says the link holds the full
// search, offers "Redact before sharing" with a list of what changed, and warns about very long
// links. The page never writes the link into its own URL, and never navigates or reloads.
// Everything from the query is shown with textContent only.
import type { FormatOptions } from '@makepretty/core';
import type { EditorView } from '@codemirror/view';
import { redact, type Redaction } from '../redact.js';
import { encodeShare, LONG_LINK_CHARS } from '../share.js';
import type { Store } from '../state.js';
import { setupMenuPopover } from './popover.js';
import type { Status } from './status.js';

export interface ShareEnv {
  readonly clipboard: Pick<Clipboard, 'writeText'> | undefined;
  /** The page's address without query or fragment: origin + pathname. */
  readonly pageUrl: string;
}

export interface ShareOutcome {
  readonly ok: boolean;
  readonly message: string;
  /** Only when ok. */
  readonly link?: string;
  readonly changes: readonly Redaction[];
  /** The link is past LONG_LINK_CHARS. */
  readonly long: boolean;
}

export const EMPTY_SHARE_MESSAGE =
  'Nothing to share yet: paste a search, or pick one from Examples.';
export const TOO_LARGE_SHARE_MESSAGE =
  'This search is too long for a share link (a link holds up to 100 KB). Use Copy instead.';
export const BLOCKED_SHARE_MESSAGE =
  "Couldn't copy the link: this browser blocked clipboard access. Try again, or use Copy to share the search as text.";
export const SHARED_MESSAGE =
  'Link copied ✓. It contains your full search: anyone with the link can read it.';
export const SHARED_REDACTED_MESSAGE =
  'Redacted link copied ✓. Check the changes below: anything else in the search is still in the link.';
export const NOTHING_TO_REDACT_MESSAGE =
  'Link copied ✓. Found no IP addresses or long quoted text to redact, so it contains your full search.';

export function longLinkMessage(length: number): string {
  return `This link is ${length.toLocaleString('en')} characters long. Some chat apps and email programs cut long links short, so check it opens before you rely on it.`;
}

export async function shareFlow(
  text: string,
  settings: FormatOptions,
  redactOn: boolean,
  env: ShareEnv,
): Promise<ShareOutcome> {
  const fail = (message: string): ShareOutcome => ({
    ok: false,
    message,
    changes: [],
    long: false,
  });
  if (text.trim() === '') return fail(EMPTY_SHARE_MESSAGE);
  const redacted = redactOn ? redact(text) : { text, changes: [] };
  const encoded = encodeShare(redacted.text, settings);
  if (!encoded.ok)
    return fail(encoded.reason === 'empty' ? EMPTY_SHARE_MESSAGE : TOO_LARGE_SHARE_MESSAGE);
  const link = env.pageUrl + encoded.hash;
  if (!env.clipboard?.writeText) return fail(BLOCKED_SHARE_MESSAGE);
  try {
    await env.clipboard.writeText(link);
  } catch {
    return fail(BLOCKED_SHARE_MESSAGE);
  }
  const message = !redactOn
    ? SHARED_MESSAGE
    : redacted.changes.length > 0
      ? SHARED_REDACTED_MESSAGE
      : NOTHING_TO_REDACT_MESSAGE;
  return {
    ok: true,
    message,
    link,
    changes: redacted.changes,
    long: link.length > LONG_LINK_CHARS,
  };
}

/** Matches `.popover-share` in styles.css. */
const SHARE_MENU_WIDTH_REM = 24;

/** How many changes the popover lists before "and N more". */
export const MAX_LISTED_CHANGES = 20;

export function setupShare(view: EditorView, store: Store, status: Status): void {
  const button = document.getElementById('btn-share');
  const menu = document.getElementById('share-menu');
  const result = document.getElementById('share-result');
  const redactBox = document.getElementById('share-redact');
  const changesList = document.getElementById('share-changes');
  const more = document.getElementById('share-more');
  const long = document.getElementById('share-long');
  if (!button || !menu || !result || !(redactBox instanceof HTMLInputElement)) return;

  const render = (outcome: ShareOutcome): void => {
    result.textContent = outcome.message;
    result.classList.toggle('status-error', !outcome.ok);
    if (changesList) {
      const items = outcome.changes.slice(0, MAX_LISTED_CHANGES).map((change) => {
        const item = document.createElement('li');
        const original = document.createElement('code');
        original.textContent = change.original;
        const replacement = document.createElement('code');
        replacement.textContent = change.replacement;
        const times = change.count > 1 ? ` (${change.count} times)` : '';
        item.append(original, ' → ', replacement, times);
        return item;
      });
      changesList.replaceChildren(...items);
      changesList.hidden = items.length === 0;
    }
    if (more) {
      const extra = outcome.changes.length - MAX_LISTED_CHANGES;
      more.textContent = extra > 0 ? `…and ${extra.toLocaleString('en')} more.` : '';
      more.hidden = extra <= 0;
    }
    if (long) {
      long.textContent = outcome.long && outcome.link ? longLinkMessage(outcome.link.length) : '';
      long.hidden = !outcome.long;
    }
  };

  const run = async (): Promise<ShareOutcome> =>
    shareFlow(view.state.doc.toString(), store.getState().settings, redactBox.checked, {
      clipboard: typeof navigator === 'undefined' ? undefined : navigator.clipboard,
      pageUrl: location.origin + location.pathname,
    });

  setupMenuPopover(menu, button, SHARE_MENU_WIDTH_REM);
  menu.addEventListener('toggle', (e) => {
    button.setAttribute('aria-expanded', String(e.newState === 'open'));
  });
  button.addEventListener('click', () => {
    void run().then((outcome) => {
      if (!outcome.ok) {
        if (menu.matches(':popover-open')) menu.hidePopover();
        status.show(outcome.message, { error: true });
        return;
      }
      render(outcome);
      status.show(outcome.message);
      if (!menu.matches(':popover-open')) menu.showPopover();
    });
  });
  redactBox.addEventListener('change', () => {
    void run().then((outcome) => {
      render(outcome);
      status.show(outcome.message, { error: !outcome.ok });
    });
  });
}
