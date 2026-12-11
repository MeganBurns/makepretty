import { DEFAULT_FORMAT_OPTIONS } from '@makepretty/core';
import { describe, expect, it, vi } from 'vitest';
import { SETTINGS_KEY, type SettingsStorage } from './settings.js';
import { createStore } from './state.js';

const DEFAULTS = { ...DEFAULT_FORMAT_OPTIONS, theme: 'system' };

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
    expect(store.getState().settings).toEqual(DEFAULTS);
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
    expect(store.getState().settings).toEqual(DEFAULTS);
    unsubscribe();
    store.setSettings({ indent: 2 });
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('keeps working when storage is unavailable', () => {
    const store = createStore({ getText: () => '', storage: null });
    store.setSettings({ pipePosition: 'lineEnd' });
    expect(store.getState().settings.pipePosition).toBe('lineEnd');
  });

  it('applies share-link settings for this page only, until the user saves', () => {
    const storage = memory(JSON.stringify({ v: 1, indent: 2 }));
    const store = createStore({ getText: () => '', storage });
    const before = storage.data.get(SETTINGS_KEY);
    const listener = vi.fn();
    store.subscribe(listener);

    store.useLinkSettings({ keywordCase: 'upper', indent: 'tab' });
    expect(store.getState()).toMatchObject({
      linkSettings: true,
      settings: { indent: 'tab', keywordCase: 'upper' },
    });
    expect(storage.data.get(SETTINGS_KEY)).toBe(before);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ linkSettings: true }));

    // A second link applies on top of the saved settings, not the first link's.
    store.useLinkSettings({ pipePosition: 'lineEnd' });
    expect(store.getState().settings).toMatchObject({
      indent: 2,
      keywordCase: 'preserve',
      pipePosition: 'lineEnd',
    });

    // A link without options goes back to the saved settings.
    store.useLinkSettings({});
    expect(store.getState()).toMatchObject({
      linkSettings: false,
      settings: { indent: 2, pipePosition: 'lineStart' },
    });
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ linkSettings: false }));
    const calls = listener.mock.calls.length;
    store.useLinkSettings({});
    expect(listener).toHaveBeenCalledTimes(calls); // nothing to undo: no notification

    // Saving keeps what is shown, and ends link mode.
    store.useLinkSettings({ keywordCase: 'lower' });
    store.setSettings(store.getState().settings);
    expect(store.getState().linkSettings).toBe(false);
    expect(JSON.parse(storage.data.get(SETTINGS_KEY)!)).toMatchObject({
      indent: 2,
      keywordCase: 'lower',
    });
    store.useLinkSettings({ indent: 4 });
    store.useLinkSettings({});
    expect(store.getState().settings.keywordCase).toBe('lower');
  });

  it('validates share-link settings like any patch', () => {
    const store = createStore({ getText: () => '', storage: null });
    store.useLinkSettings({ indent: 9 as never, printWidth: 5000 });
    expect(store.getState().settings).toMatchObject({ indent: 4, printWidth: 1000 });
  });

  it('saves the theme alone, leaving share-link settings unsaved and in use', () => {
    const storage = memory(JSON.stringify({ v: 1, indent: 2 }));
    const store = createStore({ getText: () => '', storage });
    const listener = vi.fn();
    store.subscribe(listener);
    store.useLinkSettings({ indent: 'tab', theme: 'light' } as never);
    expect(store.getState().settings.theme).toBe('system'); // a link can't set it

    store.setTheme('dark');
    expect(store.getState()).toMatchObject({
      linkSettings: true,
      settings: { indent: 'tab', theme: 'dark' },
    });
    expect(JSON.parse(storage.data.get(SETTINGS_KEY)!)).toMatchObject({ indent: 2, theme: 'dark' });
    expect(listener).toHaveBeenCalledTimes(2);

    store.useLinkSettings({});
    expect(store.getState().settings).toMatchObject({ indent: 2, theme: 'dark' });
    store.setTheme('neon' as never);
    expect(store.getState().settings.theme).toBe('system');
    store.setTheme('dark');
    store.resetSettings();
    expect(store.getState().settings).toEqual(DEFAULTS);
  });
});
