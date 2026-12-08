import { DEFAULT_FORMAT_OPTIONS } from '@makepretty/core';
import { describe, expect, it, vi } from 'vitest';
import { SETTINGS_KEY, type SettingsStorage } from './settings.js';
import { createStore } from './state.js';

function memory(initial?: string): SettingsStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(SETTINGS_KEY, initial);
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe('createStore', () => {
  it('loads saved settings and reads text from the editor on demand', () => {
    let text = 'index=a';
    const store = createStore({
      getText: () => text,
      storage: memory(JSON.stringify({ v: 1, indent: 2 })),
    });
    const state = store.getState();
    expect(state.settings.indent).toBe(2);
    expect(state.text).toBe('index=a');
    text = 'index=b';
    expect(store.getState().text).toBe('index=b');
  });

  it('starts from defaults with tampered storage', () => {
    const store = createStore({ getText: () => '', storage: memory('{"__proto__":{"v":1}}') });
    expect(store.getState().settings).toEqual(DEFAULT_FORMAT_OPTIONS);
  });

  it('validates patches, saves settings only (never text), and notifies subscribers', () => {
    const storage = memory();
    const store = createStore({ getText: () => 'index=secret | stats count', storage });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.setSettings({ indent: 2, printWidth: 5 });
    expect(store.getState().settings).toMatchObject({ indent: 2, printWidth: 20 });
    expect(listener).toHaveBeenCalledTimes(1);

    store.setSettings({ indent: 7 as never, keywordCase: 'shout' as never });
    expect(store.getState().settings).toMatchObject({ indent: 4, keywordCase: 'preserve' });

    store.setSettings(JSON.parse('{"__proto__":{"indent":"tab"}}') as never);
    expect(store.getState().settings.indent).toBe(4);

    const saved = storage.data.get(SETTINGS_KEY)!;
    expect(saved).not.toContain('secret');
    expect([...storage.data.keys()]).toEqual([SETTINGS_KEY]);

    store.resetSettings();
    expect(store.getState().settings).toEqual(DEFAULT_FORMAT_OPTIONS);
    unsubscribe();
    store.setSettings({ indent: 2 });
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('keeps working when storage is unavailable', () => {
    const store = createStore({ getText: () => '', storage: null });
    store.setSettings({ pipePosition: 'lineEnd' });
    expect(store.getState().settings.pipePosition).toBe('lineEnd');
  });
});
