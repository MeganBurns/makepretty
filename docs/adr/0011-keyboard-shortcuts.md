# 0011. Keyboard shortcuts across keyboard layouts

Status: Accepted · Date: 2026-12-08

## Context

Step 3.1 adds two shortcuts: Ctrl/Cmd+Shift+F (Format, the same as Splunk) and `?` (shortcut cheat
sheet). CLAUDE.md §10 requires them to work on non-English keyboard layouts (Splunk's own Ctrl+\ fails
on some). Browsers report both `event.key` (the character the layout produces) and `event.code` (the
physical key, named after its US-QWERTY position). Neither one is right for every layout on its own.

## Decision

- **Format** matches Ctrl or Cmd, plus Shift, without Alt, and then either:
  - `event.key` is `f` or `F`, which follows the letter on every Latin layout (QWERTY, AZERTY, QWERTZ,
    Dvorak, Colemak); or
  - `event.key` is not an ASCII letter and `event.code === 'KeyF'`, which covers non-Latin layouts
    (Cyrillic, Greek, Hebrew, Arabic, …) where the F key types another script.

  If the F-position key types a *Latin* letter (for example U on Dvorak), the shortcut stays on the
  letter F. Alt is excluded because AltGr reports as Ctrl+Alt on Windows.
- **`?`** matches `event.key === '?'` with no Ctrl, Cmd or Alt, so it is whatever the layout types a
  question mark with. It only fires when focus is not in the editor or a form field, because `?` is
  valid in a query.
- One capture-phase `keydown` listener on `document` handles both, so they work whether or not the
  editor has focus. Neither fires while a modal dialog is open. The matching logic is pure
  (`packages/web/src/shortcuts.ts`) and unit-tested. An e2e test sends a Cyrillic `Ф` / `KeyF` keydown.

## Consequences

- Known limitations, also shown in the cheat sheet:
  - On a non-Latin layout, Format uses the physical F key.
  - Opening the cheat sheet with `?` needs focus outside the editor; the toolbar's "Keyboard
    shortcuts" button works everywhere.
- Rebinding shortcuts (CLAUDE.md §10) is deferred. When it is added, store bindings as `event.code` plus
  modifiers and validate them like the other settings.
- Undo and redo are CodeMirror's own bindings, which already handle layouts the same way.
