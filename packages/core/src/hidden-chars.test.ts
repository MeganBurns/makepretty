import process from 'node:process';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { findHiddenChars, isInvisible } from './hidden-chars.js';

const runs = Number(process.env.FUZZ_RUNS) || 100;

describe('findHiddenChars', () => {
  it('finds nothing in plain ASCII SPL', () => {
    expect(findHiddenChars('index=main | stats count by host')).toEqual([]);
  });

  it('handles 1 MB of zero-width spaces without throwing', () => {
    const matches = findHiddenChars('\u200b'.repeat(1_000_000));
    expect(matches).toHaveLength(1_000_000);
    expect(matches[999_999]).toMatchObject({ start: 999_999, end: 1_000_000 });
  }, 30_000); // 1 MB under coverage instrumentation: the timeout only catches a hang.

  it('flags a bidi override character and reports its position and label', () => {
    const input = 'index=main‮evil';
    const matches = findHiddenChars(input);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ start: 10, end: 11, char: '‮' });
    expect(matches[0]?.label).toMatch(/bidi/i);
  });

  it('flags a bidi isolate control character', () => {
    expect(findHiddenChars('⁦x⁩')).toHaveLength(2);
  });

  it.each([
    [0x202a, '‪'],
    [0x202b, '‫'],
    [0x202c, '‬'],
    [0x202d, '‭'],
    [0x202e, '‮'],
    [0x2066, '⁦'],
    [0x2067, '⁧'],
    [0x2068, '⁨'],
    [0x2069, '⁩'],
    [0x200b, '​'],
    [0x200c, '‌'],
    [0x200d, '‍'],
    [0xfeff, '﻿'],
    [0x00a0, ' '],
    [0x201c, '“'],
    [0x201d, '”'],
    [0x2018, '‘'],
    [0x2019, '’'],
    [0xff5c, '｜'],
    [0xff3b, '［'],
    [0xff3d, '］'],
    [0x202f, '\u202f'],
    [0x2007, '\u2007'],
    [0x2060, '\u2060'],
    [0x200e, '\u200e'],
    [0x200f, '\u200f'],
    [0x061c, '\u061c'],
    [0x00ad, '\u00ad'],
    [0x2223, '\u2223'],
    [0x01c0, '\u01c0'],
    [0x2502, '\u2502'],
  ])('flags every known code point, U+%s', (codePoint, char) => {
    const matches = findHiddenChars(char);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ char, codePoint });
    expect(matches[0]?.label.length).toBeGreaterThan(0);
  });

  it.each([0x2223, 0x01c0, 0x2502])('labels U+%s as a pipe look-alike', (codePoint) => {
    expect(findHiddenChars(String.fromCodePoint(codePoint))[0]?.label).toMatch(/looks like a pipe/);
  });

  it.each([0x200e, 0x200f, 0x061c])('labels U+%s as a bidi control', (codePoint) => {
    expect(findHiddenChars(String.fromCodePoint(codePoint))[0]?.label).toMatch(/bidi/);
  });

  it('isInvisible is true for zero-width and bidi characters only', () => {
    for (const cp of [0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202e, 0x2066, 0x2069])
      expect(isInvisible(cp)).toBe(true);
    for (const cp of [0xfeff, 0x2060, 0x061c, 0x00ad]) expect(isInvisible(cp)).toBe(true);
    for (const cp of [0x00a0, 0x202f, 0x2007, 0x201c, 0xff5c, 0x2502, 0x7c, 0x20])
      expect(isInvisible(cp)).toBe(false);
  });

  it('every invisible character is also flagged', () => {
    for (let cp = 0; cp <= 0xffff; cp++)
      if (isInvisible(cp)) expect(findHiddenChars(String.fromCodePoint(cp))).toHaveLength(1);
  });

  it('returns no match for an ordinary character', () => {
    expect(findHiddenChars('a')).toEqual([]);
  });

  it('flags zero-width characters, including the BOM', () => {
    for (const char of ['​', '‌', '‍', '﻿']) {
      const matches = findHiddenChars(`a${char}b`);
      expect(matches).toHaveLength(1);
      expect(matches[0]?.char).toBe(char);
    }
  });

  it('flags a non-breaking space', () => {
    const matches = findHiddenChars('index=main count');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.label).toMatch(/non-breaking space/i);
  });

  it('flags smart quotes', () => {
    for (const char of ['“', '”', '‘', '’']) {
      expect(findHiddenChars(char)).toHaveLength(1);
    }
  });

  it('flags full-width look-alike pipe and brackets', () => {
    const matches = findHiddenChars('search index=a｜"evil"［］');
    expect(matches.map((m) => m.char)).toEqual(['｜', '［', '］']);
  });

  it('flags hidden characters even inside an otherwise ordinary string literal', () => {
    // The lexer swallows these unchanged inside an open STRING; detection must not rely on tokenize().
    const input = 'search title="hello​world"';
    const matches = findHiddenChars(input);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.char).toBe('​');
  });

  it('reports multiple matches in document order with correct offsets', () => {
    const input = 'a b​c';
    const matches = findHiddenChars(input);
    expect(matches).toHaveLength(2);
    expect(matches[0]).toMatchObject({ start: 1, end: 2 });
    expect(matches[1]).toMatchObject({ start: 3, end: 4 });
  });

  it('never throws on arbitrary unicode input and only ever reports real substrings', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 2000 }), (s) => {
        expect(() => findHiddenChars(s)).not.toThrow();
        for (const m of findHiddenChars(s)) {
          expect(s.slice(m.start, m.end)).toBe(m.char);
        }
      }),
      { numRuns: runs },
    );
  });
});
