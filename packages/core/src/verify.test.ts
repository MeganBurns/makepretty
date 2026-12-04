import { describe, expect, it } from 'vitest';
import { verify } from './verify.js';

const ok = (input: string, output: string, keywordCase?: 'preserve' | 'upper' | 'lower') =>
  verify(input, output, keywordCase === undefined ? undefined : { keywordCase }).ok;

describe('verify', () => {
  describe('passes when only layout changes', () => {
    it.each([
      ['identical text', 'index=main | stats count', 'index=main | stats count'],
      ['whitespace runs re-spaced', 'search  a\t\tb', 'search a b'],
      ['a space becomes a newline', 'eval a=1, b=2', 'eval a=1,\n    b=2'],
      ['a gap is added before a pipe', 'a|stats count', 'a\n| stats count'],
      ['a gap is removed after a pipe', 'a | stats', 'a |stats'],
      ['a gap is added after "["', 'x [search y]', 'x [ search y]'],
      ['a gap is removed before "]"', 'x [search y ]', 'x [search y]'],
      ['leading and trailing whitespace', '  \n search a \n', 'search a'],
      ['CRLF vs LF', 'a\r\n| b', 'a\n| b'],
      ['empty vs whitespace-only', '', ' \n\t '],
    ])('%s', (_name, input, output) => {
      expect(ok(input, output)).toBe(true);
    });

    it('allows by/as/over/where to change case when keywordCase is not preserve', () => {
      const input = 'stats count as n by host | chart count over h | tstats count where x=1';
      const output = 'stats count AS n BY host | chart count OVER h | tstats count WHERE x=1';
      expect(ok(input, output, 'upper')).toBe(true);
      expect(ok(output, input, 'lower')).toBe(true);
    });
  });

  describe('fails when meaning could change', () => {
    it.each([
      ['a token is dropped', 'search a b', 'search a'],
      ['a token is added', 'search a', 'search a b'],
      ['a string changes', 'search "a  b"', 'search "a b"'],
      ['a regex changes', 'rex "(?<u>\\w+)"', 'rex "(?<u>\\w +)"'],
      ['a comment is dropped', 'search a ```c```', 'search a'],
      ['a comment changes', 'search a ```c  d```', 'search a ```c d```'],
      ['a macro changes', 'search `m(1, 2)`', 'search `m(1,2)`'],
      ['a dashboard token changes', 'index=$a$', 'index=$b$'],
      ['tokens are reordered', 'search a b', 'search b a'],
      // Re-lexing alone would miss this one: both sides are two STRING tokens.
      ['a gap between strings is closed', 'search "x" "y"', 'search "x""y"'],
      ['a gap is opened mid-command', 'eval x=1', 'eval x = 1'],
      ['a gap is opened after a comma', 'eval x=if(a,b,c)', 'eval x=if(a, b, c)'],
      ['a gap is opened before "["', 'x=[search y]', 'x= [search y]'],
      ['a gap is closed after "]"', 'x [search y] z', 'x [search y]z'],
      ['words are fused', 'search a b', 'search ab'],
    ])('%s', (_name, input, output) => {
      expect(ok(input, output)).toBe(false);
    });

    it('rejects a keyword case change under keywordCase: preserve (and by default)', () => {
      expect(ok('stats count by host', 'stats count BY host', 'preserve')).toBe(false);
      expect(ok('stats count by host', 'stats count BY host')).toBe(false);
    });

    it('never allows a case change outside by/as/over/where', () => {
      // OUTPUT is an uppercase-only keyword: lowercased it is a WORD, so the types differ.
      expect(ok('lookup l id OUTPUT name', 'lookup l id output name', 'lower')).toBe(false);
      // Booleans are case-sensitive: lowercase "and" is a search term.
      expect(ok('search a AND b', 'search a and b', 'lower')).toBe(false);
      expect(ok('search Error', 'search error', 'lower')).toBe(false);
    });

    it('reports where the first mismatch is in the input, without any query text', () => {
      const result = verify('search a b c', 'search a x c');
      expect(result).toEqual({ ok: false, start: 9, end: 10 });
    });

    it('reports the end of input when the output has extra tokens', () => {
      expect(verify('search a', 'search a b')).toEqual({ ok: false, start: 8, end: 8 });
    });
  });

  it('handles 1 MB inputs without throwing (it lexes both texts itself)', () => {
    const input = 'index=main\n| eval x=if(a>1, "y", "n")\n| stats count by host\n'.repeat(17_000);
    expect(verify(input, input)).toEqual({ ok: true });
    expect(verify(input, input.replaceAll('\n', ' '))).toEqual({ ok: true });
    expect(verify('\n'.repeat(1_000_000), '')).toEqual({ ok: true });
  }, 30_000); // 1 MB under coverage instrumentation: the timeout only catches a hang.
});
