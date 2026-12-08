// Shared behaviour for the toolbar's native popover menus (Examples, Copy as…): place the menu under
// its button, kept on screen (CSSOM only, never an HTML or style string), and focus its first item.
export function setupMenuPopover(menu: HTMLElement, opener: HTMLElement | null): void {
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open' || !opener) return;
    const r = opener.getBoundingClientRect();
    const width = Math.min(window.innerWidth - 16, 18 * 16);
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - width - 8)))}px`;
  });
  menu.addEventListener('toggle', (e) => {
    if (e.newState === 'open') menu.querySelector('button')?.focus();
  });
}
