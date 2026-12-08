// The one state object (CLAUDE.md §9): the editor text and the settings. The UI reads from here,
// and settings are saved to storage only from here. The editor owns the live document, so `text`
// is read from it on demand instead of copying up to 1 MB on every keystroke.
import { normalizeOptions } from '@makepretty/core';
import { loadSettings, saveSettings, type Settings, type SettingsStorage } from './settings.js';

export interface AppState {
  readonly text: string;
  readonly settings: Settings;
}

export interface Store {
  getState(): AppState;
  /** Validates, applies and saves. Unknown keys and invalid values are ignored. */
  setSettings(patch: Partial<Settings>): void;
  resetSettings(): void;
  subscribe(listener: (state: AppState) => void): () => void;
}

export interface StoreOptions {
  getText: () => string;
  storage: SettingsStorage | null;
}

export function createStore({ getText, storage }: StoreOptions): Store {
  let settings = loadSettings(storage);
  const listeners = new Set<(state: AppState) => void>();

  const getState = (): AppState => ({
    get text() {
      return getText();
    },
    settings,
  });

  const commit = (next: Settings): void => {
    settings = next;
    saveSettings(storage, settings);
    const state = getState();
    for (const listener of listeners) listener(state);
  };

  return {
    getState,
    setSettings(patch) {
      const merged: Record<string, unknown> = { ...settings };
      for (const key of Object.keys(settings) as (keyof Settings)[]) {
        if (Object.hasOwn(patch, key)) merged[key] = patch[key];
      }
      commit(Object.freeze(normalizeOptions(merged)));
    },
    resetSettings() {
      commit(Object.freeze(normalizeOptions(undefined)));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
