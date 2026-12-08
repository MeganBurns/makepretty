// Keyboard shortcut cheat sheet: a static modal <dialog> in index.html; this only opens and closes it.
export interface CheatSheet {
  open(): void;
}

export function setupCheatSheet(opener: HTMLElement | null): CheatSheet {
  const dialog = document.getElementById('help-dialog');
  if (!(dialog instanceof HTMLDialogElement)) return { open() {} };
  let returnTo: HTMLElement | null = null;
  const open = (): void => {
    if (dialog.open) return;
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : opener;
    dialog.showModal();
  };
  dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => (returnTo ?? opener)?.focus());
  opener?.addEventListener('click', open);
  return { open };
}
