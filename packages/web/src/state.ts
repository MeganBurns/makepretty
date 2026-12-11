// The one state object (CLAUDE.md §9): the editor text and the settings. The UI reads from here,
// and settings are saved to storage only from here. The editor owns the live document, so `text`
// is read from it on demand instead of copying up to 1 MB on every keystroke.
import type { FormatOptions } from '@makepretty/core';
import {
  defaultSettings,
  loadSettings,
  normalizeSettings,
  normalizeTheme,
  saveSettings,
  type Settings,
  type SettingsStorage,
  type Theme,
} from './settings.js';

export interface AppState {
  readonly text: string;
  readonly settings: Settings;
  /** True while settings from a share link are in use: applied to this page only, not saved. */
  readonly linkSettings: boolean;
}

export interface Store {
  getState(): AppState;
  /** Validates, applies and saves. Unknown keys and invalid values are ignored. */
  setSettings(patch: Partial<Settings>): void;
  resetSettings(): void;
  /**
   * Applies and saves the theme alone. Not through setSettings: while a share link's options are in
   * use, that would save them too.
   */
  setTheme(theme: Theme): void;
  /**
   * Applies options from a share link on top of the saved settings, for this page only: validated
   * like any patch, but not saved. The next setSettings/resetSettings saves as usual. An empty
   * patch goes back to the saved settings.
   */
  useLinkSettings(patch: Partial<FormatOptions>): void;
  subscribe(listener: (state: AppState) => void): () => void;
}

export interface StoreOptions {
  getText: () => string;
  storage: SettingsStorage | null;
}

export function createStore({ getText, storage }: StoreOptions): Store {
  let settings = loadSettings(storage);
  /** The settings as last loaded or saved: what a share link's options are applied on top of. */
  let saved = settings;
  let linkSettings = false;
  const listeners = new Set<(state: AppState) => void>();

  const getState = (): AppState => ({
    get text() {
      return getText();
    },
    settings,
    linkSettings,
  });

  const merge = (base: Settings, patch: Partial<Settings>): Settings => {
    const merged: Record<string, unknown> = { ...base };
    for (const key of Object.keys(base) as (keyof Settings)[]) {
      if (Object.hasOwn(patch, key)) merged[key] = patch[key];
    }
    return normalizeSettings(merged);
  };

  const notify = (): void => {
    const state = getState();
    for (const listener of listeners) listener(state);
  };

  /** `save`: the user's choice, stored. `link`: a share link's, not stored. `restore`: back to saved. */
  const commit = (next: Settings, mode: 'save' | 'link' | 'restore'): void => {
    settings = next;
    linkSettings = mode === 'link';
    if (mode === 'save') {
      saved = next;
      saveSettings(storage, settings);
    }
    notify();
  };

  return {
    getState,
    setSettings(patch) {
      commit(merge(settings, patch), 'save');
    },
    resetSettings() {
      commit(defaultSettings(), 'save');
    },
    useLinkSettings(patch) {
      if (Object.keys(patch).length === 0) {
        // A link without options: back to the user's own settings, if an earlier link changed them.
        if (linkSettings) commit(saved, 'restore');
        return;
      }
      // A link never changes the theme, whatever it claims.
      commit(normalizeSettings({ ...merge(saved, patch), theme: saved.theme }), 'link');
    },
    setTheme(value) {
      const theme = normalizeTheme(value);
      saved = normalizeSettings({ ...saved, theme });
      settings = normalizeSettings({ ...settings, theme });
      saveSettings(storage, saved);
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
