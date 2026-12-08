// Copy text / HTML / Markdown (CLAUDE.md §6, §10). Copies the current editor text, formatted or
// not. Clipboard access is write-only: this never reads the clipboard or asks for clipboard-read.
// Nothing is inserted into the page (no hidden-textarea execCommand fallback): if the browser blocks
// the clipboard, the status line says how to copy by hand. Errors are never logged with query text.
import type { EditorView } from '@codemirror/view';
import { toHtml, toMarkdown } from '../copy-formats.js';
import type { Status } from './status.js';

export type CopyFormat = 'text' | 'html' | 'markdown';

/** The parts of the browser this needs, injectable so the logic is unit-testable in Node. */
export interface ClipboardEnv {
  readonly clipboard: Pick<Clipboard, 'writeText' | 'write'> | undefined;
  readonly ClipboardItem: (new (items: Record<string, Blob>) => ClipboardItem) | undefined;
}

export interface CopyOutcome {
  readonly ok: boolean;
  readonly message: string;
}

const LABEL: Record<CopyFormat, string> = { text: 'text', html: 'HTML', markdown: 'Markdown' };

export const EMPTY_COPY_MESSAGE = 'Nothing to copy yet: paste a search, or pick one from Examples.';
export const BLOCKED_COPY_MESSAGE =
  "Couldn't copy: this browser blocked clipboard access. Select the text in the editor and press Ctrl+C (⌘C on a Mac).";
export const NO_HTML_COPY_MESSAGE =
  "Couldn't copy as HTML: this browser can't put HTML on the clipboard. Try Copy (plain text) or Markdown.";

export async function copyAs(
  format: CopyFormat,
  text: string,
  env: ClipboardEnv,
): Promise<CopyOutcome> {
  if (text === '') return { ok: false, message: EMPTY_COPY_MESSAGE };
  const { clipboard } = env;
  try {
    if (format === 'html') {
      if (!clipboard?.write || !env.ClipboardItem)
        return { ok: false, message: NO_HTML_COPY_MESSAGE };
      // Both flavours in one item: rich targets take the HTML, plain-text targets the exact text.
      const item = new env.ClipboardItem({
        'text/html': new Blob([toHtml(text)], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      });
      await clipboard.write([item]);
    } else {
      if (!clipboard?.writeText) return { ok: false, message: BLOCKED_COPY_MESSAGE };
      await clipboard.writeText(format === 'markdown' ? toMarkdown(text) : text);
    }
  } catch {
    return { ok: false, message: BLOCKED_COPY_MESSAGE };
  }
  return { ok: true, message: `Copied ✓ (${LABEL[format]})` };
}

function browserEnv(): ClipboardEnv {
  return {
    // Optional chaining: both are missing on insecure (http) origins and in some older browsers.
    clipboard: typeof navigator === 'undefined' ? undefined : navigator.clipboard,
    ClipboardItem: typeof ClipboardItem === 'undefined' ? undefined : ClipboardItem,
  };
}

export function setupCopy(view: EditorView, status: Status): void {
  const run = async (format: CopyFormat): Promise<void> => {
    const outcome = await copyAs(format, view.state.doc.toString(), browserEnv());
    status.show(outcome.message, { error: !outcome.ok });
  };
  const bind = (id: string, format: CopyFormat): void => {
    const button = document.getElementById(id);
    button?.addEventListener('click', () => {
      const menu = document.getElementById('copy-menu');
      if (menu?.matches(':popover-open')) menu.hidePopover();
      void run(format);
    });
  };
  bind('btn-copy', 'text');
  bind('btn-copy-html', 'html');
  bind('btn-copy-markdown', 'markdown');
}
