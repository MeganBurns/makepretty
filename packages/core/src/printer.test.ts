import { describe, expect, it } from 'vitest';
import { format } from './format.js';
import { tokenize } from './lexer.js';
import { parse } from './parser.js';
import { DEFAULT_FORMAT_OPTIONS, print, type FormatOptions } from './printer.js';

// format() refuses unbalanced input before printing, so the printer's paths for an unclosed
// "[" or "(" are only reachable through print() itself (the parser still builds a tree for them).
// These tests pin those paths deterministically. print() output here never goes through verify(),
// so each test also checks that the significant tokens come out unchanged and in order.

const printRaw = (src: string, options?: Partial<FormatOptions>): string =>
  print(parse(tokenize(src)).pipeline, { ...DEFAULT_FORMAT_OPTIONS, ...options });

function significant(text: string): string[] {
  return tokenize(text)
    .filter((t) => t.type !== 'WHITESPACE' && t.type !== 'NEWLINE')
    .map((t) => `${t.type}:${t.value}`);
}

const lines = (...ls: string[]): string => ls.join('\n');

describe('print — unclosed containers (unreachable through format())', () => {
  const cases: { name: string; input: string; expected: string }[] = [
    {
      name: 'an unclosed single-command subsearch (inline)',
      input: 'search a [search b',
      expected: 'search a [search b',
    },
    {
      name: 'an unclosed multi-command subsearch (block)',
      input: 'search a [search b | stats count',
      expected: lines('search a', '    [ search b', '    | stats count'),
    },
    {
      name: 'an unclosed function call in a measured eval',
      input: 'eval x=if(a, b',
      expected: 'eval x=if(a, b',
    },
    { name: 'an unclosed group in a measured eval', input: 'eval x=(a+b', expected: 'eval x=(a+b' },
  ];

  it.each(cases)('$name', ({ input, expected }) => {
    expect(format(input).formatted).toBe(false);
    const out = printRaw(input);
    expect(out).toBe(expected);
    expect(significant(out)).toEqual(significant(input));
  });
});
