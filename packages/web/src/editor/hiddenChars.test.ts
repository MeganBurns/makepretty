import { EditorSelection, EditorState } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';
import { findHiddenChars } from '@makepretty/core';
import { build, hiddenCharWarnings, matchAtCursor } from './hiddenChars.js';

// `findHiddenChars` is wrapped as a mock (defaulting to the real implementation) so the test
// below can override its return value to simulate a core regression, without affecting any
// other test that might import this module.
vi.mock('@makepretty/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@makepretty/core')>();
  return {
    ...actual,
    findHiddenChars: vi.fn(actual.findHiddenChars),
  };
});

describe('build', () => {
  it('never throws even if core returns overlapping matches, and falls back to no decorations', () => {
    vi.mocked(findHiddenChars).mockReturnValueOnce([
      { start: 5, end: 10, char: '​', codePoint: 0x200b, label: 'zero-width space' },
      { start: 0, end: 3, char: '​', codePoint: 0x200b, label: 'zero-width space' }, // out of order
    ]);
    // The fallback logs by design; assert that exact log and keep it out of the test output.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      let result: ReturnType<typeof build> | undefined;
      expect(() => {
        result = build('whatever');
      }).not.toThrow();
      expect(result).toEqual({ matches: [], decorations: Decoration.none });
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        '[makepretty] hidden-character scan failed',
        expect.any(Error),
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});

function classesOf(doc: string): string[] {
  const out: string[] = [];
  build(doc).decorations.between(0, doc.length, (_from, _to, deco) => {
    out.push(String((deco.spec as { class?: string }).class));
  });
  return out;
}

describe('marks', () => {
  it('gives zero-width and bidi characters the invisible class, look-alikes only the base class', () => {
    expect(classesOf('a\u200bb\u202ec\u00add')).toEqual([
      'cm-hidden-char cm-hidden-char-invisible',
      'cm-hidden-char cm-hidden-char-invisible',
      'cm-hidden-char cm-hidden-char-invisible',
    ]);
    expect(classesOf('a\uff5cb\u00a0c\u2502')).toEqual([
      'cm-hidden-char',
      'cm-hidden-char',
      'cm-hidden-char',
    ]);
  });
});

describe('matchAtCursor', () => {
  const at = (doc: string, anchor: number, head = anchor) =>
    matchAtCursor(
      EditorState.create({
        doc,
        selection: EditorSelection.single(anchor, head),
        extensions: hiddenCharWarnings(),
      }),
    );

  it('finds the character just after or just before the cursor', () => {
    expect(at('ab\u200bcd', 2)?.codePoint).toBe(0x200b); // after
    expect(at('ab\u200bcd', 3)?.codePoint).toBe(0x200b); // before
    expect(at('ab\u200bcd', 1)).toBeUndefined();
    expect(at('ab\u200bcd', 4)).toBeUndefined();
  });

  it('prefers the character after the cursor when two are side by side', () => {
    expect(at('a\u200b\u202eb', 2)?.codePoint).toBe(0x202e);
    expect(at('a\u200b\u202eb', 3)?.codePoint).toBe(0x202e);
    expect(at('a\u200b\u202eb', 1)?.codePoint).toBe(0x200b);
  });

  it('shows nothing for a selection or a document without marks', () => {
    expect(at('ab\u200bcd', 1, 3)).toBeUndefined();
    expect(at('plain', 0)).toBeUndefined();
    expect(at('', 0)).toBeUndefined();
  });

  it('works at the edges of the document and over many marks', () => {
    expect(at('\u200b', 0)?.start).toBe(0);
    expect(at('\u200b', 1)?.start).toBe(0);
    const many = 'x\u200b'.repeat(10_000);
    // Marks sit at odd offsets: offset 10 001 is just before one, 10 000 just after the previous.
    expect(at(many, 10_001)?.start).toBe(10_001);
    expect(at(many, 10_000)?.start).toBe(9_999);
    expect(at('xx\u200b'.repeat(10_000), 3 * 5_000 + 1)).toBeUndefined();
  });
});
