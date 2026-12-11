// Light/dark override (CLAUDE.md §10). styles.css does the rest: `data-theme` sets `color-scheme`,
// which picks one side of every light-dark() colour. public/assets/theme-init.js applies the saved
// choice before the first paint; this keeps it in step with the settings afterwards.
import type { Store } from '../state.js';

export function setupTheme(store: Store, root: HTMLElement): void {
  const apply = (): void => {
    const { theme } = store.getState().settings;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
  };
  store.subscribe(apply);
  apply();
}
