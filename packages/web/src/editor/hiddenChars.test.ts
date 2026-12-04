import { Decoration } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';
import { findHiddenChars } from '@makepretty/core';
import { build } from './hiddenChars.js';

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
