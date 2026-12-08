import { describe, expect, it } from 'vitest';
import { isFormatShortcut, isHelpShortcut, type KeyLike } from './shortcuts.js';

const key = (k: Partial<KeyLike>): KeyLike => ({
  key: '',
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...k,
});

describe('isFormatShortcut', () => {
  it.each([
    ['Ctrl+Shift+F', { key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true }],
    ['Cmd+Shift+F (lowercase key)', { key: 'f', code: 'KeyF', metaKey: true, shiftKey: true }],
    ['Cyrillic layout (ф on the F key)', { key: 'Ф', code: 'KeyF', ctrlKey: true, shiftKey: true }],
    ['Greek layout (φ on the F key)', { key: 'Φ', code: 'KeyF', ctrlKey: true, shiftKey: true }],
    ['Dvorak (letter F on another key)', { key: 'F', code: 'KeyY', ctrlKey: true, shiftKey: true }],
  ])('matches %s', (_, k) => {
    expect(isFormatShortcut(key(k))).toBe(true);
  });

  it.each([
    ['no Shift', { key: 'f', code: 'KeyF', ctrlKey: true }],
    ['no Ctrl/Cmd', { key: 'F', code: 'KeyF', shiftKey: true }],
    ['with Alt (AltGr)', { key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true, altKey: true }],
    [
      'Dvorak U (a Latin letter on the F key)',
      { key: 'U', code: 'KeyF', ctrlKey: true, shiftKey: true },
    ],
    ['another key', { key: 'G', code: 'KeyG', ctrlKey: true, shiftKey: true }],
  ])('ignores %s', (_, k) => {
    expect(isFormatShortcut(key(k))).toBe(false);
  });
});

describe('isHelpShortcut', () => {
  it('matches ? (with or without Shift, wherever the layout puts it)', () => {
    expect(isHelpShortcut(key({ key: '?', shiftKey: true, code: 'Slash' }))).toBe(true);
    expect(isHelpShortcut(key({ key: '?', code: 'Minus' }))).toBe(true);
  });
  it('ignores ? with command modifiers, and other keys', () => {
    expect(isHelpShortcut(key({ key: '?', ctrlKey: true }))).toBe(false);
    expect(isHelpShortcut(key({ key: '?', altKey: true }))).toBe(false);
    expect(isHelpShortcut(key({ key: '/', code: 'Slash' }))).toBe(false);
  });
});
