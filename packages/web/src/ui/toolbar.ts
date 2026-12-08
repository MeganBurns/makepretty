// Wires the static toolbar in index.html: Format, Minify, the examples menu and the shortcuts.
import type { EditorView } from '@codemirror/view';
import { format, minify, type FormatResult } from '@makepretty/core';
import { applyTransform, replaceDocument } from '../editor/commands.js';
import type { Example } from '../examples.js';
import { isFormatShortcut, isHelpShortcut } from '../shortcuts.js';
import type { Store } from '../state.js';
import type { CheatSheet } from './cheatsheet.js';
import type { Status } from './status.js';

export interface ToolbarDeps {
  view: EditorView;
  store: Store;
  status: Status;
  cheatSheet: CheatSheet;
  examples: readonly Example[];
}

const EMPTY_MESSAGE = 'Nothing to format yet: paste a search, or pick one from Examples.';

export function setupToolbar({ view, store, status, cheatSheet, examples }: ToolbarDeps): void {
  const run = (verb: 'Formatted' | 'Minified', fn: (text: string) => FormatResult): void => {
    const outcome = applyTransform(view, fn);
    switch (outcome.kind) {
      case 'empty':
        status.show(EMPTY_MESSAGE);
        break;
      case 'unchanged':
        status.show(
          verb === 'Formatted'
            ? 'Already formatted: nothing changed.'
            : 'Already on one line: nothing changed.',
        );
        break;
      case 'changed':
        status.show(`${verb}. Press Ctrl+Z (⌘Z on a Mac) to undo.`);
        break;
      case 'refused': {
        const d = outcome.diagnostic;
        const message = d?.message ?? "Couldn't format safely.";
        status.show(`${message} Your text was left unchanged.`, {
          error: true,
          range: d && d.end > d.start ? { from: d.start, to: d.end } : undefined,
        });
        break;
      }
    }
  };
  const runFormat = (): void => run('Formatted', (t) => format(t, store.getState().settings));
  const runMinify = (): void => run('Minified', minify);

  document.getElementById('btn-format')?.addEventListener('click', runFormat);
  document.getElementById('btn-minify')?.addEventListener('click', runMinify);

  setupExamples(view, status, examples);

  document.addEventListener(
    'keydown',
    (e) => {
      if (document.querySelector('dialog[open]')) return; // modal open: leave keys to it
      if (isFormatShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        runFormat();
      } else if (isHelpShortcut(e) && !isTextEntry(e.target)) {
        e.preventDefault();
        cheatSheet.open();
      }
    },
    { capture: true },
  );
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest('.cm-editor')) return true;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

function setupExamples(view: EditorView, status: Status, examples: readonly Example[]): void {
  const menu = document.getElementById('examples-menu');
  const list = menu?.querySelector('.popover-list');
  if (!menu || !list) return;
  for (const example of examples) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-menu';
    button.textContent = example.label;
    button.addEventListener('click', () => {
      menu.hidePopover();
      replaceDocument(view, example.text);
      status.show(`Loaded example: ${example.label}. Press Format to tidy it.`);
      view.focus();
    });
    item.append(button);
    list.append(item);
  }
  const opener = document.getElementById('btn-examples');
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open' || !opener) return;
    // Place the menu under its button, kept on screen (CSSOM, not an HTML or style string).
    const r = opener.getBoundingClientRect();
    const width = Math.min(window.innerWidth - 16, 18 * 16);
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - width - 8)))}px`;
  });
  menu.addEventListener('toggle', (e) => {
    if (e.newState === 'open') list.querySelector('button')?.focus();
  });
}
