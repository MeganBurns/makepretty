// These commands only use the view's state, dispatch and focus, so a stand-in view is enough.
import { history, undo } from '@codemirror/commands';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';
import type { FormatResult } from '@makepretty/core';
import {
  applyTransform,
  editedSinceLoad,
  EXAMPLE_EVENT,
  FORMAT_EVENT,
  isEdited,
  inputCap,
  insertText,
  replaceDocument,
  revealRange,
} from './commands.js';

function setup(doc: string, selection: { anchor: number; head?: number } = { anchor: 0 }) {
  const onReject = vi.fn();
  const view = {
    state: EditorState.create({ doc, selection, extensions: [history(), inputCap(20, onReject)] }),
    dispatch(...specs: TransactionSpec[]) {
      this.state = this.state.update(...specs).state;
    },
    focus: vi.fn(),
  };
  const undoOnce = () => undo({ state: view.state, dispatch: (tr) => (view.state = tr.state) });
  return {
    view,
    asView: view as unknown as EditorView,
    text: () => view.state.doc.toString(),
    undoOnce,
    onReject,
  };
}

const result = (r: Partial<FormatResult>): FormatResult => ({
  text: '',
  formatted: true,
  diagnostics: [],
  ...r,
});

describe('insertText', () => {
  it('inserts at a position and selects what was added', () => {
    const { view, asView, text } = setup('ab');
    insertText(asView, 'X\r\nY', 'input.drop', 1);
    expect(text()).toBe('aX\nYb');
    expect(view.state.selection.main).toMatchObject({ from: 1, to: 4 });
  });

  it('replaces the selection, as its own undo step', () => {
    const { asView, text, undoOnce } = setup('abcd', { anchor: 1, head: 3 });
    insertText(asView, '1', 'input.paste');
    insertText(asView, '2', 'input.paste');
    expect(text()).toBe('a12d');
    undoOnce();
    expect(text()).toBe('a1d');
    undoOnce();
    expect(text()).toBe('abcd');
  });

  it.each([undefined, 0])('is refused if the result would be over the cap (at %s)', (pos) => {
    const { asView, text, onReject } = setup('x'.repeat(15));
    insertText(asView, 'y'.repeat(6), 'input.drop', pos);
    expect(text()).toBe('x'.repeat(15));
    expect(onReject).toHaveBeenCalledOnce();
  });
});

describe('inputCap', () => {
  it('allows text up to the cap', () => {
    const { asView, text, onReject } = setup('');
    insertText(asView, 'x'.repeat(20), 'input.paste');
    expect(text()).toHaveLength(20);
    expect(onReject).not.toHaveBeenCalled();
  });

  it('always allows shrinking', () => {
    const { view, text, onReject } = setup('x'.repeat(30));
    view.dispatch({ changes: { from: 0, to: 5 } });
    expect(text()).toHaveLength(25);
    expect(onReject).not.toHaveBeenCalled();
  });

  it('caps our own formatter output too (no exemption)', () => {
    const { view, text, onReject } = setup('x'.repeat(18));
    view.dispatch({ changes: { from: 0, insert: 'yyyyy' }, userEvent: FORMAT_EVENT });
    expect(text()).toHaveLength(18);
    expect(onReject).toHaveBeenCalledTimes(1);
  });
});

describe('applyTransform', () => {
  it('replaces the document, and one undo brings it back', () => {
    const { asView, text, undoOnce } = setup('a |b');
    expect(applyTransform(asView, () => result({ text: 'a\n| b' }))).toEqual({ kind: 'changed' });
    expect(text()).toBe('a\n| b');
    undoOnce();
    expect(text()).toBe('a |b');
  });

  it('leaves the document alone when empty, unchanged or refused', () => {
    expect(applyTransform(setup(' \n').asView, () => result({}))).toEqual({ kind: 'empty' });
    const { asView, text } = setup('a');
    expect(applyTransform(asView, (t) => result({ text: t }))).toEqual({ kind: 'unchanged' });
    expect(applyTransform(asView, () => result({ text: 'b', formatted: false }))).toEqual({
      kind: 'refused',
      diagnostic: undefined,
    });
    expect(text()).toBe('a');
  });

  it('refuses a result longer than the cap, leaving the document alone', () => {
    const { asView, text, onReject } = setup('a | b');
    const long = 'a\n' + ' '.repeat(30) + '| b';
    expect(applyTransform(asView, () => result({ text: long }), 20)).toEqual({ kind: 'tooLarge' });
    expect(text()).toBe('a | b');
    expect(onReject).not.toHaveBeenCalled(); // applyTransform's own message, not the paste one
    expect(applyTransform(asView, () => result({ text: 'a\n| b' }), 20)).toEqual({
      kind: 'changed',
    });
  });

  it('still lets an over-cap document shrink (Minify of text that is already too long)', () => {
    const { asView, text } = setup('a     |     b');
    expect(applyTransform(asView, () => result({ text: 'a | b' }), 3)).toEqual({ kind: 'changed' });
    expect(text()).toBe('a | b');
  });
});

describe('replaceDocument and revealRange', () => {
  it('replaces everything, undoably', () => {
    const { asView, text, undoOnce } = setup('old');
    replaceDocument(asView, 'new one');
    expect(text()).toBe('new one');
    undoOnce();
    expect(text()).toBe('old');
  });

  it('clamps the range to the document', () => {
    const { view, asView } = setup('abc');
    revealRange(asView, -5, 99);
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 3 });
    expect(view.focus).toHaveBeenCalled();
  });
});

describe('editedSinceLoad', () => {
  const make = () =>
    EditorState.create({ doc: 'index=a', extensions: [history(), editedSinceLoad] });

  it('starts unedited, and typing marks it edited', () => {
    const state = make();
    expect(isEdited(state)).toBe(false);
    const typed = state.update({
      changes: { from: 7, insert: 'b' },
      userEvent: 'input.type',
    }).state;
    expect(isEdited(typed)).toBe(true);
  });

  it('Format keeps the flag as it was; loading text resets it', () => {
    const state = make();
    const formatted = state.update({
      changes: { from: 0, insert: ' ' },
      userEvent: FORMAT_EVENT,
    }).state;
    expect(isEdited(formatted)).toBe(false);
    const typed = formatted.update({ changes: { from: 0, insert: 'x' } }).state;
    expect(
      isEdited(typed.update({ changes: { from: 0, insert: ' ' }, userEvent: FORMAT_EVENT }).state),
    ).toBe(true);
    const loaded = typed.update({
      changes: { from: 0, insert: 'y' },
      userEvent: EXAMPLE_EVENT,
    }).state;
    expect(isEdited(loaded)).toBe(false);
  });

  it('a selection change alone is not an edit, and a state without the field reads as unedited', () => {
    expect(isEdited(make().update({ selection: { anchor: 2 } }).state)).toBe(false);
    expect(isEdited(EditorState.create({ doc: 'x' }))).toBe(false);
  });
});
