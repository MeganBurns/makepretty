// Opening a share link (CLAUDE.md §6, §9): the decoded text goes into the editor as text only, the
// link's formatting options apply to this page only, and hidden/look-alike characters get a banner.
// Problems go to the status line with fixed text that never quotes the link. Nothing here navigates,
// reloads or writes the URL.
import type { EditorView } from '@codemirror/view';
import { replaceDocument } from '../editor/commands.js';
import {
  decodeShare,
  describeHiddenChars,
  loadedMessage,
  SHARE_ERROR_MESSAGES,
  type DecodeResult,
} from '../share.js';
import type { Store } from '../state.js';
import type { Status } from './status.js';

/** Decodes the page's own fragment. Call before mounting the editor, to use the text as its start. */
export function readSharedLink(): DecodeResult {
  return decodeShare(location.hash);
}

export interface LinkDeps {
  readonly view: EditorView;
  readonly store: Store;
  readonly status: Status;
}

/**
 * Reports `initial` (already in the editor if it was ok) and opens links pasted into the address
 * bar later (`hashchange`), as one undoable replacement of the editor text.
 */
export function setupSharedLinks(initial: DecodeResult, { view, store, status }: LinkDeps): void {
  const banner = document.getElementById('link-banner');
  const bannerText = document.getElementById('link-banner-text');
  document.getElementById('link-banner-dismiss')?.addEventListener('click', () => {
    if (banner) banner.hidden = true;
    view.focus();
  });

  const report = (result: DecodeResult): void => {
    if (result.kind === 'none') return;
    if (result.kind === 'error') {
      status.show(SHARE_ERROR_MESSAGES[result.code], { error: true });
      return;
    }
    store.useLinkSettings(result.options);
    status.show(loadedMessage(result.options));
    if (banner && bannerText) {
      bannerText.textContent =
        result.hiddenChars.length > 0 ? describeHiddenChars(result.hiddenChars) : '';
      banner.hidden = result.hiddenChars.length === 0;
    }
  };

  report(initial);
  window.addEventListener('hashchange', () => {
    const result = readSharedLink();
    if (result.kind === 'ok') replaceDocument(view, result.text);
    report(result);
  });
}
