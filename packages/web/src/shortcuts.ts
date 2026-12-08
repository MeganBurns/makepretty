// Keyboard shortcut matching, kept pure so it can be unit-tested without a DOM.
// Layout notes (docs/adr/0011-keyboard-shortcuts.md):
// - Format is Ctrl/Cmd+Shift+F, like Splunk. On Latin layouts the letter F is used wherever it sits
//   (e.g. Dvorak). On layouts whose F key types something else (Cyrillic, Greek, …) the physical
//   F key (event.code 'KeyF') is used instead.
// - `?` is whatever key combination the layout uses to type a question mark.

export interface KeyLike {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

function isAsciiLetter(key: string): boolean {
  if (key.length !== 1) return false;
  const c = key.charCodeAt(0) | 0x20;
  return c >= 0x61 && c <= 0x7a;
}

export function isFormatShortcut(e: KeyLike): boolean {
  if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey) return false;
  if (e.key === 'f' || e.key === 'F') return true;
  return !isAsciiLetter(e.key) && e.code === 'KeyF';
}

/** `?` with no command modifiers. The caller checks that focus isn't in a text field. */
export function isHelpShortcut(e: KeyLike): boolean {
  return e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey;
}
