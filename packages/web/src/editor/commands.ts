// Editor-level actions: Format/Minify as one undoable step, loading an example, and the input cap.
import { isolateHistory } from '@codemirror/commands';
import { EditorState, StateField, type Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { FormatDiagnostic, FormatResult } from '@makepretty/core';
import { mapOffset } from '../cursor.js';
import { MAX_EDITOR_CHARS } from '../limits.js';

/** userEvent for Format/Minify replacing the whole document (capped like any edit: see applyTransform). */
export const FORMAT_EVENT = 'input.format';
export const EXAMPLE_EVENT = 'input.example';

export type TransformOutcome =
  | { readonly kind: 'empty' }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'tooLarge' }
  | { readonly kind: 'refused'; readonly diagnostic: FormatDiagnostic | undefined };

/**
 * Runs `transform` (format or minify) on the whole document. On success, replaces the document in
 * one transaction, isolated in the undo history so one Ctrl+Z restores the exact previous text, and
 * keeps the cursor on the same token. On refusal, the document is left untouched. So is it when the
 * result would be longer than `max` (CLAUDE.md §6: the 1 MB editor cap applies to our own output too;
 * indentation can make formatted text much longer than its input, audit 2026-12 #4).
 */
export function applyTransform(
  view: EditorView,
  transform: (text: string) => FormatResult,
  max: number = MAX_EDITOR_CHARS,
): TransformOutcome {
  const before = view.state.doc.toString();
  if (before.trim() === '') return { kind: 'empty' };
  const result = transform(before);
  if (!result.formatted) return { kind: 'refused', diagnostic: result.diagnostics[0] };
  if (result.text === before) return { kind: 'unchanged' };
  if (result.text.length > max && result.text.length > before.length) return { kind: 'tooLarge' };
  const head = mapOffset(before, result.text, view.state.selection.main.head);
  view.dispatch({
    changes: { from: 0, to: before.length, insert: result.text },
    selection: { anchor: head },
    scrollIntoView: true,
    userEvent: FORMAT_EVENT,
    annotations: isolateHistory.of('full'),
  });
  return { kind: 'changed' };
}

/**
 * Whether the user changed the text since it was last loaded (first mount, an example or a share
 * link: all `EXAMPLE_EVENT`). Format and Minify don't count: they only re-lay-out the same search.
 * Undo/redo do count, to be safe. Used to ask before a new share link replaces the user's work.
 */
export const editedSinceLoad = StateField.define<boolean>({
  create: () => false,
  update(edited, tr) {
    if (!tr.docChanged) return edited;
    if (tr.isUserEvent(EXAMPLE_EVENT)) return false;
    if (tr.isUserEvent(FORMAT_EVENT)) return edited;
    return true;
  },
});

export function isEdited(state: EditorState): boolean {
  return state.field(editedSinceLoad, false) ?? false;
}

/** Replaces the document (e.g. with an example) as one undoable step. */
export function replaceDocument(view: EditorView, text: string): void {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: 0 },
    scrollIntoView: true,
    userEvent: EXAMPLE_EVENT,
    annotations: isolateHistory.of('full'),
  });
}

/** Inserts `text` at `pos`, or (no `pos`) in place of the selection, as one undoable step. */
export function insertText(
  view: EditorView,
  text: string,
  userEvent: 'input.drop' | 'input.paste',
  pos?: number,
): void {
  const { state } = view;
  const annotations = isolateHistory.of('full');
  if (pos === undefined) {
    view.dispatch(state.replaceSelection(text), { userEvent, annotations, scrollIntoView: true });
    return;
  }
  const changes = state.changes({ from: pos, insert: text });
  const selection = { anchor: changes.mapPos(pos, -1), head: changes.mapPos(pos, 1) };
  view.dispatch({ changes, selection, userEvent, annotations });
}

/** Selects [from, to) (clamped to the document) and focuses the editor. */
export function revealRange(view: EditorView, from: number, to: number): void {
  const len = view.state.doc.length;
  const a = Math.max(0, Math.min(len, from));
  const b = Math.max(a, Math.min(len, to));
  view.dispatch({ selection: { anchor: a, head: b }, scrollIntoView: true });
  view.focus();
}

/**
 * Rejects edits that would grow the document past `max` characters (CLAUDE.md §6) and calls
 * `onReject`. Shrinking edits are always allowed. Format/Minify output is checked first by
 * applyTransform (with its own message); this is the backstop.
 */
export function inputCap(max: number, onReject: () => void): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.newDoc.length <= max) return tr;
    if (tr.newDoc.length <= tr.startState.doc.length) return tr;
    onReject();
    return [];
  });
}
