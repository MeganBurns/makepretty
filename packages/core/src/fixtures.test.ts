// Expected-output fixtures (CLAUDE.md §11): every tests/fixtures/NAME.spl is formatted and compared
// with its hand-written NAME.formatted.spl. Conventions: tests/fixtures/README.md.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { format, minify, normalizeOptions, type FormatOptions } from './format.js';
import { tokenize } from './lexer.js';

const DIR = new URL('../../../tests/fixtures/', import.meta.url);
const MIN_PAIRS = 60;
const CASEABLE = new Set(['by', 'as', 'over', 'where']);

const files = readdirSync(DIR).sort();

interface Fixture {
  readonly name: string;
  readonly input: string;
  readonly expected: string;
  readonly options: FormatOptions;
  readonly refused: boolean;
}

function read(file: string): string {
  return readFileSync(new URL(file, DIR), 'utf8');
}

/** Files end with one newline so editors leave them alone; it isn't part of the query. */
function dropFinalNewline(text: string): string {
  if (text.endsWith('\r\n')) return text.slice(0, -2);
  if (text.endsWith('\n')) return text.slice(0, -1);
  return text;
}

function load(name: string): Fixture {
  const refused = name.startsWith('refuse-');
  const optionsFile = `${name}.options.json`;
  const raw: unknown = files.includes(optionsFile) ? JSON.parse(read(optionsFile)) : {};
  const input = read(`${name}.spl`);
  const expected = read(`${name}.formatted.spl`);
  // A refused query comes back byte for byte, final newline included.
  return refused
    ? { name, input, expected, options: normalizeOptions(raw), refused }
    : {
        name,
        input: dropFinalNewline(input),
        expected: dropFinalNewline(expected),
        options: normalizeOptions(raw),
        refused,
      };
}

/** Non-whitespace tokens as type:value (test-local, deliberately not verify()). */
function significant(text: string, foldKeywordCase: boolean): string[] {
  return tokenize(text)
    .filter((t) => t.type !== 'WHITESPACE' && t.type !== 'NEWLINE')
    .map((t) => {
      const fold = foldKeywordCase && t.type === 'KEYWORD' && CASEABLE.has(t.value.toLowerCase());
      return `${t.type}:${fold ? t.value.toLowerCase() : t.value}`;
    });
}

const names = files
  .filter((f) => f.endsWith('.formatted.spl'))
  .map((f) => f.slice(0, -'.formatted.spl'.length));
const fixtures = names.map(load);

describe('expected-output fixtures', () => {
  it(`has at least ${MIN_PAIRS} pairs, and every file belongs to one`, () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(MIN_PAIRS);
    const known = new Set(names);
    const orphans = files.filter((f) => {
      if (f === 'README.md') return false;
      const base = f.replace(/\.(formatted\.spl|spl|options\.json)$/, '');
      return base === f || !known.has(base);
    });
    expect(orphans).toEqual([]);
    for (const n of names) expect(files, `${n}.spl missing`).toContain(`${n}.spl`);
  });

  describe.each(fixtures)('$name', ({ input, expected, options, refused }) => {
    const fold = options.keywordCase !== 'preserve';

    it('formats to the expected output', () => {
      const result = format(input, options);
      expect(result.text).toBe(expected);
      expect(result.formatted).toBe(!refused);
    });

    it('is idempotent', () => {
      expect(format(expected, options).text).toBe(expected);
    });

    it('minify(expected) keeps the input tokens', () => {
      const result = minify(expected);
      expect(result.formatted).toBe(true);
      expect(significant(result.text, fold)).toEqual(significant(input, fold));
    });
  });
});
