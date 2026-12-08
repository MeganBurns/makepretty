// Shared behaviour for the toolbar's native popovers (Examples, Copy as…, Share): place the menu under
// its button, kept on screen (CSSOM only, never an HTML or style string), and focus its first control.
/** `widthRem` must match the menu's CSS width, so the menu is kept on screen. */
export function setupMenuPopover(
  menu: HTMLElement,
  opener: HTMLElement | null,
  widthRem = 18,
): void {
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open' || !opener) return;
    const r = opener.getBoundingClientRect();
    const width = Math.min(window.innerWidth - 16, widthRem * 16);
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - width - 8)))}px`;
  });
  menu.addEventListener('toggle', (e) => {
    if (e.newState === 'open') menu.querySelector<HTMLElement>('button, input')?.focus();
  });
}
