// Dropped and pasted files (CLAUDE.md §6). Listens on the whole page, before CodeMirror (which skips
// events already marked defaultPrevented): files go through the size check instead of CodeMirror's
// uncapped reader, and the browser never opens what is dropped on the page (in a new tab, or in place of the app).
import type { EditorView } from '@codemirror/view';
import { insertText } from '../editor/commands.js';
import { dragAction, readTextFiles, type DragAction, type ReadResult } from '../files.js';
import { MAX_EDITOR_CHARS } from '../limits.js';
import type { Status } from './status.js';

export interface FileDropDeps {
  readonly view: EditorView;
  readonly status: Status;
  readonly oversizeMessage: string;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const NOT_TEXT_MESSAGE = "That doesn't look like a plain text file. Nothing was added.";
const UNREADABLE_MESSAGE = "Couldn't read that file. Nothing was added.";

export function setupFileDrop({ view, status, oversizeMessage }: FileDropDeps): void {
  const messages: Record<Exclude<ReadResult['kind'], 'ok'>, string> = {
    'too-large': oversizeMessage,
    'not-text': NOT_TEXT_MESSAGE,
    unreadable: UNREADABLE_MESSAGE,
  };

  /** Adds the files' text at `point`, or (no point) in place of the selection, like a paste. */
  const load = async (
    files: readonly File[],
    userEvent: 'input.drop' | 'input.paste',
    point?: Point,
  ): Promise<void> => {
    const result = await readTextFiles(files, MAX_EDITOR_CHARS);
    if (result.kind !== 'ok') {
      status.show(messages[result.kind], { error: true });
      return;
    }
    const text = result.texts.join(view.state.lineBreak);
    view.focus();
    insertText(view, text, userEvent, point && view.posAtCoords(point, false));
  };

  const within = (el: Element, target: EventTarget | null): boolean =>
    target instanceof Node && el.contains(target);

  /** Where dragged text may land: the editor (CodeMirror handles it) and form fields. */
  const takesText = (target: EventTarget | null): boolean =>
    within(view.contentDOM, target) ||
    (target instanceof Element && target.closest('input, textarea') !== null);

  const actionFor = (event: DragEvent): DragAction =>
    dragAction({
      files: event.dataTransfer?.types.includes('Files') === true,
      onTextField: takesText(event.target),
      dialogOpen: document.querySelector('dialog[open]') !== null,
    });

  document.addEventListener(
    'dragover',
    (event) => {
      const action = actionFor(event);
      if (action === 'leave') return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = action === 'load' ? 'copy' : 'none';
    },
    { capture: true },
  );

  document.addEventListener(
    'drop',
    (event) => {
      const action = actionFor(event);
      if (action === 'leave') return;
      event.preventDefault();
      if (action !== 'load' || !event.dataTransfer) return;
      const point = within(view.dom, event.target)
        ? { x: event.clientX, y: event.clientY }
        : undefined;
      void load([...event.dataTransfer.files], 'input.drop', point);
    },
    { capture: true },
  );

  // CodeMirror pastes a file or screenshot as empty text, which would delete the selection.
  document.addEventListener(
    'paste',
    (event) => {
      const data = event.clipboardData;
      if (!data || data.files.length === 0 || !within(view.contentDOM, event.target)) return;
      if (data.getData('text/plain') || data.getData('text/uri-list')) return;
      event.preventDefault();
      void load([...data.files], 'input.paste');
    },
    { capture: true },
  );
}
