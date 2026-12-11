// Entry point. The static shell in index.html renders without JavaScript; CodeMirror mounts into
// #editor here and the toolbar, dialogs and status line are wired up. Keep this free of DOM HTML
// sinks (Trusted Types is enforced in production): text goes in with textContent only.
import { EditorView } from '@codemirror/view';
import { FORMAT_EVENT, EXAMPLE_EVENT, inputCap, revealRange } from './editor/commands.js';
import { mountEditor } from './editor/index.js';
import { EXAMPLES } from './examples.js';
import { MAX_EDITOR_CHARS } from './limits.js';
import { browserStorage } from './settings.js';
import { createStore } from './state.js';
import { setupCheatSheet } from './ui/cheatsheet.js';
import { setupCopy } from './ui/copy.js';
import { setupFileDrop } from './ui/file-drop.js';
import { readSharedLink, setupSharedLinks } from './ui/link.js';
import { setupMenuPopover } from './ui/popover.js';
import { setupReportLink } from './ui/report-link.js';
import { setupSettingsDrawer } from './ui/settings-drawer.js';
import { setupShare } from './ui/share.js';
import { createStatus, type Status } from './ui/status.js';
import { setupTheme } from './ui/theme.js';
import { setupToolbar } from './ui/toolbar.js';

const OVERSIZE_MESSAGE = `That would make the search longer than ${MAX_EDITOR_CHARS.toLocaleString('en')} characters (about 1 MB), the most this page handles. Nothing was added.`;

const container = document.getElementById('editor');
if (container) {
  // The status line is created before the editor (the input cap reports through it).
  const ref: { view?: EditorView } = {};
  const status: Status = createStatus((range) => {
    if (ref.view) revealRange(ref.view, range.from, range.to);
  });
  // A share link's text replaces the first example, as the editor's starting text (so undo can't
  // bring the example back). An invalid link leaves the example and is reported below.
  const link = readSharedLink();
  const startText = link.kind === 'ok' ? link.text : (EXAMPLES[0]?.text ?? '');
  const editor = mountEditor(container, startText, 'editor-help', [
    inputCap(MAX_EDITOR_CHARS, () => status.show(OVERSIZE_MESSAGE, { error: true })),
    // A message about earlier text goes stale as soon as the user edits.
    EditorView.updateListener.of((update) => {
      const ours = update.transactions.some(
        (tr) => tr.isUserEvent(FORMAT_EVENT) || tr.isUserEvent(EXAMPLE_EVENT),
      );
      if (update.docChanged && !ours) status.clear();
    }),
  ]);
  ref.view = editor;
  const store = createStore({
    getText: () => editor.state.doc.toString(),
    storage: browserStorage(),
  });
  setupTheme(store, document.documentElement);
  const cheatSheet = setupCheatSheet(document.getElementById('btn-help'));
  setupSettingsDrawer(store, document.getElementById('btn-settings'));
  setupToolbar({ view: editor, store, status, cheatSheet, examples: EXAMPLES });
  setupCopy(editor, status);
  setupFileDrop({ view: editor, status, oversizeMessage: OVERSIZE_MESSAGE });
  setupShare(editor, store, status);
  setupSharedLinks(link, { view: editor, store, status });
  const copyMenu = document.getElementById('copy-menu');
  if (copyMenu) setupMenuPopover(copyMenu, document.getElementById('btn-copy-as'));
}

setupReportLink(document.getElementById('report-link'));

// Marks that the bundle ran under the production security policy (checked by e2e and smoke tests).
document.documentElement.dataset.app = 'ready';
