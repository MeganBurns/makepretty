// Input limits (CLAUDE.md §6). Counted in UTF-16 code units, which CodeMirror tracks for free;
// for typical (ASCII) SPL that is the byte count, so the message says "about 1 MB".
export const MAX_EDITOR_CHARS = 1_000_000;
