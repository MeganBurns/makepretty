// Handling what the user drops or pastes as files (CLAUDE.md §6): the size is checked before anything is read,
// the content is plain text whatever type the file claims to be, and one bad file refuses them all.
export type TextFile = Pick<File, 'size' | 'text'>;

export type ReadResult =
  | { readonly kind: 'ok'; readonly texts: readonly string[] }
  | { readonly kind: 'too-large' | 'not-text' | 'unreadable' };

/** C0 control characters other than tab, line feed, vertical tab, form feed and carriage return. */
const isControl = (code: number): boolean => code <= 0x08 || (code >= 0x0e && code <= 0x1f);

/** Two control characters in a row: CodeMirror's own test for dropped files that aren't text. */
function looksBinary(text: string): boolean {
  let previous = false;
  for (let i = 0; i < text.length; i++) {
    const current = isControl(text.charCodeAt(i));
    if (current && previous) return true;
    previous = current;
  }
  return false;
}

/**
 * Reads `files` as UTF-8 text, unless together they are over `maxBytes`. UTF-8 never takes fewer bytes
 * than the text has UTF-16 code units, so a byte cap never lets in more than the same cap in
 * characters. Never rejects.
 */
export async function readTextFiles(
  files: readonly TextFile[],
  maxBytes: number,
): Promise<ReadResult> {
  if (files.length === 0) return { kind: 'unreadable' };
  if (files.reduce((sum, f) => sum + f.size, 0) > maxBytes) return { kind: 'too-large' };
  let texts: string[];
  try {
    texts = await Promise.all(files.map((f) => f.text()));
  } catch {
    return { kind: 'unreadable' }; // a folder, or a file that has gone or can't be opened
  }
  return texts.some(looksBinary) ? { kind: 'not-text' } : { kind: 'ok', texts };
}

/** What to do with a drag or drop: `leave` it alone, `block` it, or `load` its files. */
export type DragAction = 'leave' | 'block' | 'load';

/**
 * Files always load, except under an open dialog. Anything else (a link, text) is left to the editor
 * and form fields, and blocked elsewhere, where the browser would open a link.
 */
export function dragAction(drag: {
  readonly files: boolean;
  readonly onTextField: boolean;
  readonly dialogOpen: boolean;
}): DragAction {
  if (drag.files) return drag.dialogOpen ? 'block' : 'load';
  return drag.onTextField ? 'leave' : 'block';
}
