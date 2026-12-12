import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { splHighlight } from './highlight.js';
import { editedSinceLoad } from './commands.js';
import { hiddenCharWarnings } from './hiddenChars.js';

/**
 * Mounts the SPL editor as a child of `container` (which keeps its own `role="region"
 * aria-label="SPL editor"` from the static shell — CM6 only adds its own `.cm-editor` inside it,
 * so e2e assertions on that region stay valid). `helpId` points at the static, visually-hidden
 * hint in index.html documenting Escape-then-Tab (CM6's own built-in way to leave a Tab-trapping
 * editor with the keyboard — see indentWithTab below). `extra` adds app-level extensions (the
 * input cap, update listeners).
 */
export function mountEditor(
  container: HTMLElement,
  doc: string,
  helpId: string,
  extra: readonly Extension[] = [],
): EditorView {
  const state = EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': 'SPL editor', 'aria-describedby': helpId }),
      splHighlight(),
      hiddenCharWarnings(),
      editedSinceLoad,
      placeholder('Paste or type an SPL search here, or pick one from Examples.'),
      ...extra,
    ],
  });
  return new EditorView({ state, parent: container });
}
