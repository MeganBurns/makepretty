// Settings drawer: a native modal <dialog> (focus trap, Escape and top layer for free). Every control
// writes through the store, and the controls are redrawn from the store, never the other way round.
import { normalizeTheme, type Settings } from '../settings.js';
import type { Store } from '../state.js';

export function setupSettingsDrawer(store: Store, opener: HTMLElement | null): void {
  const dialog = document.getElementById('settings-dialog');
  if (!(dialog instanceof HTMLDialogElement)) return;

  const radios = (name: string): HTMLInputElement[] =>
    Array.from(dialog.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`));
  const indent = radios('indent');
  const pipePosition = radios('pipePosition');
  const theme = radios('theme');
  const keywordCase = dialog.querySelector<HTMLSelectElement>('#opt-keywordCase');
  const breakLongLists = dialog.querySelector<HTMLInputElement>('#opt-breakLongLists');
  const printWidth = dialog.querySelector<HTMLInputElement>('#opt-printWidth');

  const linkNote = dialog.querySelector<HTMLElement>('#link-settings-note');

  const render = (s: Settings, fromLink: boolean): void => {
    if (linkNote) linkNote.hidden = !fromLink;
    for (const r of indent) r.checked = r.value === String(s.indent);
    for (const r of pipePosition) r.checked = r.value === s.pipePosition;
    for (const r of theme) r.checked = r.value === s.theme;
    if (keywordCase) keywordCase.value = s.keywordCase;
    if (breakLongLists) breakLongLists.checked = s.breakLongLists;
    if (printWidth) printWidth.value = String(s.printWidth);
  };

  for (const r of indent) {
    r.addEventListener('change', () => {
      store.setSettings({ indent: r.value === 'tab' ? 'tab' : r.value === '2' ? 2 : 4 });
    });
  }
  for (const r of pipePosition) {
    r.addEventListener('change', () => {
      store.setSettings({ pipePosition: r.value === 'lineEnd' ? 'lineEnd' : 'lineStart' });
    });
  }
  for (const r of theme) {
    r.addEventListener('change', () => store.setTheme(normalizeTheme(r.value)));
  }
  keywordCase?.addEventListener('change', () => {
    const v = keywordCase.value;
    store.setSettings({ keywordCase: v === 'upper' || v === 'lower' ? v : 'preserve' });
  });
  breakLongLists?.addEventListener('change', () => {
    store.setSettings({ breakLongLists: breakLongLists.checked });
  });
  printWidth?.addEventListener('change', () => {
    const n = printWidth.valueAsNumber;
    // Invalid or empty input: keep the current value; the store clamps out-of-range numbers.
    if (Number.isFinite(n)) store.setSettings({ printWidth: n });
    render(store.getState().settings, store.getState().linkSettings);
  });
  dialog.querySelector('#settings-reset')?.addEventListener('click', () => store.resetSettings());
  // Settings from a share link apply to this page only until the user keeps them.
  dialog.querySelector('#link-settings-save')?.addEventListener('click', () => {
    store.setSettings(store.getState().settings);
    // The note (and this button) are now hidden: keep focus inside the dialog.
    dialog.querySelector<HTMLElement>('[data-close]')?.focus();
  });
  dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => opener?.focus());

  store.subscribe((state) => render(state.settings, state.linkSettings));
  render(store.getState().settings, store.getState().linkSettings);
  opener?.addEventListener('click', () => dialog.showModal());
}
