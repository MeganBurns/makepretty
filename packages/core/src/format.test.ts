import process from 'node:process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMAT_OPTIONS,
  format,
  minify,
  normalizeOptions,
  type FormatOptions,
} from './format.js';
import { tokenize } from './lexer.js';
import { anyInput, balancedSpl, formatOptions } from './test-support/spl-arbitraries.js';
import { extraCases, trickyInputCases } from './test-support/tricky-inputs.js';

const runs = Number(process.env.FUZZ_RUNS) || 100;
// Each property run formats up to three texts (~3 ms locally, more under coverage), so the
// timeout scales with FUZZ_RUNS instead of using Vitest's 5 s default.
const fuzzTimeout = 10_000 + runs * 20;

const fmt = (text: string, options?: Partial<FormatOptions>): string => {
  const result = format(text, options);
  expect(result.formatted, JSON.stringify(result.diagnostics)).toBe(true);
  return result.text;
};

const lines = (...ls: string[]): string => ls.join('\n');

// ---- Test-local oracle (deliberately not verify(): using it here would be circular, since
// format() falls back to the input whenever verify() fails).
// Canonical form: each non-whitespace token as type:value, with a gap marker before it when the
// text had whitespace there, except at the structural boundaries (around "|", after "[", before
// "]") where layout may change. Keyword values are lowercased when re-casing is allowed.
const CASEABLE = new Set(['by', 'as', 'over', 'where']);
function canonical(text: string, ignoreKeywordCase: boolean): string[] {
  const out: string[] = [];
  let gap = false;
  let prev = '';
  for (const t of tokenize(text)) {
    if (t.type === 'WHITESPACE' || t.type === 'NEWLINE') {
      gap = true;
      continue;
    }
    const structural =
      prev === 'PIPE' || t.type === 'PIPE' || prev === 'LBRACKET' || t.type === 'RBRACKET';
    const value =
      ignoreKeywordCase && t.type === 'KEYWORD' && CASEABLE.has(t.value.toLowerCase())
        ? t.value.toLowerCase()
        : t.value;
    out.push(`${prev !== '' && gap && !structural ? '␠' : ''}${t.type}:${value}`);
    prev = t.type;
    gap = false;
  }
  return out;
}

function significant(text: string): string[] {
  return tokenize(text)
    .filter((t) => t.type !== 'WHITESPACE' && t.type !== 'NEWLINE')
    .map((t) => `${t.type}:${t.value}`);
}

describe('format — layout', () => {
  describe('pipes', () => {
    it('puts each later command on its own line, pipe first', () => {
      expect(fmt('index=main | stats count by host | sort -count')).toBe(
        lines('index=main', '| stats count by host', '| sort -count'),
      );
    });

    it('keeps a leading pipe on the first command and never adds one', () => {
      expect(fmt('| makeresults|eval x=1')).toBe(lines('| makeresults', '| eval x=1'));
      expect(fmt('eval x=1 | table x')).toBe(lines('eval x=1', '| table x'));
    });

    it('pipePosition lineEnd ends each line with the pipe', () => {
      expect(fmt('index=main | stats count | table host', { pipePosition: 'lineEnd' })).toBe(
        lines('index=main |', 'stats count |', 'table host'),
      );
    });

    it('a trailing pipe with no command is kept, on its own line', () => {
      const result = format('search a |');
      expect(result.text).toBe(lines('search a', '|'));
      expect(result.formatted).toBe(true);
      expect(result.diagnostics.map((d) => d.code)).toEqual(['missing-command-name']);
    });
  });

  describe('whitespace inside a command', () => {
    it('collapses every whitespace run, newlines included, to one space', () => {
      expect(fmt('search   a\n\n  b\t\tc')).toBe('search a b c');
      expect(fmt('| eval a=1,\n            b=2')).toBe('| eval a=1, b=2');
    });

    it('never adds a gap where there was none', () => {
      expect(fmt('eval x=if(a>1,"y","n")')).toBe('eval x=if(a>1,"y","n")');
      expect(fmt('eval full=first." ".last')).toBe('eval full=first." ".last');
    });

    it('drops leading and trailing whitespace', () => {
      expect(fmt('\n\n   search a   \n')).toBe('search a');
    });

    it('copies strings, regexes, macros, comments and tokens byte for byte', () => {
      const input =
        'rex field=_raw "(?<user>[^|\\]]+)\\|" | `m(1,  "x")` | eval s="a   b\tc" ```c  d``` | search $tok$';
      expect(fmt(input)).toBe(
        lines(
          'rex field=_raw "(?<user>[^|\\]]+)\\|"',
          '| `m(1,  "x")`',
          '| eval s="a   b\tc" ```c  d```',
          '| search $tok$',
        ),
      );
    });
  });

  describe('subsearches', () => {
    it('keeps a single-command subsearch inline and tight when it fits', () => {
      expect(fmt('index=a [ search index=b ] | table x')).toBe(
        lines('index=a [search index=b]', '| table x'),
      );
      expect(fmt('| inputlookup x.csv | append [| inputlookup y.csv]')).toBe(
        lines('| inputlookup x.csv', '| append [| inputlookup y.csv]'),
      );
    });

    it('breaks a multi-command subsearch into a bracket-led block', () => {
      expect(fmt('index=a | join id [search index=b | fields id] | table id')).toBe(
        lines('index=a', '| join id', '    [ search index=b', '    | fields id ]', '| table id'),
      );
    });

    it('indents one more level per nesting depth', () => {
      expect(fmt('index=a [search index=b [search index=c | fields id] | fields id]')).toBe(
        lines(
          'index=a',
          '    [ search index=b',
          '        [ search index=c',
          '        | fields id ]',
          '    | fields id ]',
        ),
      );
    });

    it('breaks a single-command subsearch that would overflow printWidth', () => {
      expect(
        fmt('index=a [search index=bbbbbbbbbbbb sourcetype=cccccccc]', { printWidth: 30 }),
      ).toBe(lines('index=a', '    [ search index=bbbbbbbbbbbb sourcetype=cccccccc ]'));
    });

    it('handles a subsearch whose implicit search starts with a group', () => {
      expect(fmt('index=a [ (x OR y) ]')).toBe('index=a [(x OR y)]');
      expect(fmt('index=a [(x OR y) | head 1]')).toBe(
        lines('index=a', '    [ (x OR y)', '    | head 1 ]'),
      );
    });

    it('makes a single-command subsearch a block when it holds a kept line break', () => {
      expect(fmt('index=a [search x ```c```\nif(a)]')).toBe(
        lines('index=a', '    [ search x ```c```', '        if(a) ]'),
      );
    });

    it('does not add a gap before "[" when there was none', () => {
      expect(fmt('| eval x=[| makeresults | eval y=1 | return y]')).toBe(
        lines('| eval x=[ | makeresults', '    | eval y=1', '    | return y ]'),
      );
    });

    it('formats a subsearch holding only whitespace', () => {
      expect(fmt('search a [ ] | head 1')).toBe(lines('search a []', '| head 1'));
    });

    it('uses the indent option: 2 spaces or a tab', () => {
      const input = 'index=a | join id [search index=b | fields id]';
      expect(fmt(input, { indent: 2 })).toBe(
        lines('index=a', '| join id', '  [ search index=b', '  | fields id ]'),
      );
      expect(fmt(input, { indent: 'tab' })).toBe(
        lines('index=a', '| join id', '\t[ search index=b', '\t| fields id ]'),
      );
    });
  });

  describe('comments', () => {
    it('keeps a comment on the same line as the command before it', () => {
      expect(fmt('index=main ```why``` | stats count')).toBe(
        lines('index=main ```why```', '| stats count'),
      );
    });

    it('keeps a comment that was on its own line on its own line', () => {
      expect(fmt('index=main\n```note```\n| stats count')).toBe(
        lines('index=main', '```note```', '| stats count'),
      );
      expect(fmt('eval a=1,\n```first```\nb=2')).toBe(
        lines('eval a=1,', '    ```first```', '    b=2'),
      );
    });

    it('keeps the line break after a comment', () => {
      expect(fmt('| eval a=1, ```first```\n  b=2 ```second```')).toBe(
        lines('| eval a=1, ```first```', '    b=2 ```second```'),
      );
    });

    it('lineEnd places the pipe after a leading comment, keeping token order', () => {
      expect(fmt('index=main\n```note```\n| stats count', { pipePosition: 'lineEnd' })).toBe(
        lines('index=main', '```note``` |', 'stats count'),
      );
    });

    it('starts the command at its own level after a header comment', () => {
      expect(fmt('```header```\nindex=a | stats count')).toBe(
        lines('```header```', 'index=a', '| stats count'),
      );
      expect(fmt('index=a [```why```\nsearch b | head 1]')).toBe(
        lines('index=a', '    [ ```why```', '    search b', '    | head 1 ]'),
      );
    });

    it('keeps a comment between "|" and the command name (measured stats command)', () => {
      expect(fmt('a | ```note``` stats count by host')).toBe(
        lines('a', '| ```note``` stats count by host'),
      );
    });

    it('measures the line after a comment that spans lines from its last line', () => {
      // The comment's first line alone is past printWidth; its last line is short, so the
      // subsearch after it still fits inline.
      const long = 'x'.repeat(40);
      const input = 'search a ```' + long + '\nend``` [search c]';
      expect(fmt(input, { printWidth: 30 })).toBe(input);
    });

    it('keeps a comment inside a group', () => {
      expect(fmt('search (a ```note``` b)')).toBe('search (a ```note``` b)');
    });

    it('formats comment-only input', () => {
      expect(fmt('```a```\n\n\n```b```')).toBe(lines('```a```', '```b```'));
    });
  });

  describe('keywordCase', () => {
    const input =
      'stats count as total by host | chart count over host | rename a as b | tstats count where x=1 by h';

    it('preserve leaves keywords alone', () => {
      expect(fmt('stats count As total By host')).toBe('stats count As total By host');
    });

    it('upper and lower re-case by/as/over/where outside expressions', () => {
      expect(fmt(input, { keywordCase: 'upper' })).toBe(
        lines(
          'stats count AS total BY host',
          '| chart count OVER host',
          '| rename a AS b',
          '| tstats count WHERE x=1 BY h',
        ),
      );
      expect(
        fmt('stats count AS total BY host | chart count OVER host', { keywordCase: 'lower' }),
      ).toBe(lines('stats count as total by host', '| chart count over host'));
    });

    it('never re-cases where they may be field names or search terms', () => {
      const tricky =
        '| where by=1 | eval as=1 | search error by host | stats count by=x | stats count(as) | where x>1';
      expect(fmt(tricky, { keywordCase: 'upper' })).toBe(
        lines(
          '| where by=1',
          '| eval as=1',
          '| search error by host',
          '| stats count by=x',
          '| stats count(as)',
          '| where x>1',
        ),
      );
    });

    it('never re-cases OUTPUT/OUTPUTNEW or booleans', () => {
      expect(fmt('lookup l id OUTPUT name AS n | search a AND b', { keywordCase: 'lower' })).toBe(
        lines('lookup l id OUTPUT name as n', '| search a AND b'),
      );
    });
  });

  describe('breakLongLists', () => {
    it('breaks a long eval list after its commas', () => {
      expect(fmt('eval aaa=1, bbb=2, ccc=3, ddd=4, eee=5, fff=6', { printWidth: 40 })).toBe(
        lines('eval aaa=1,', '    bbb=2,', '    ccc=3,', '    ddd=4,', '    eee=5,', '    fff=6'),
      );
    });

    it('leaves a list that fits, and every list when the option is off', () => {
      expect(fmt('eval aaa=1, bbb=2', { printWidth: 40 })).toBe('eval aaa=1, bbb=2');
      expect(
        fmt('eval aaa=1, bbb=2, ccc=3, ddd=4, eee=5, fff=6', {
          printWidth: 40,
          breakLongLists: false,
        }),
      ).toBe('eval aaa=1, bbb=2, ccc=3, ddd=4, eee=5, fff=6');
    });

    it('breaks case() between condition/value pairs', () => {
      expect(
        fmt('| eval sev=case(status>=500, "error", status>=400, "warn", true(), "ok")', {
          printWidth: 40,
        }),
      ).toBe(
        lines(
          '| eval sev=case(status>=500, "error",',
          '        status>=400, "warn",',
          '        true(), "ok")',
        ),
      );
    });

    it('breaks other calls one argument per line', () => {
      expect(
        fmt('| eval x=coalesce(first_choice, second_choice, third_choice)', { printWidth: 40 }),
      ).toBe(
        lines('| eval x=coalesce(first_choice,', '        second_choice,', '        third_choice)'),
      );
    });

    it('only breaks where there was a gap', () => {
      expect(
        fmt('| eval sev=case(status>=500,"error",status>=400,"warn")', { printWidth: 30 }),
      ).toBe('| eval sev=case(status>=500,"error",status>=400,"warn")');
    });

    it('breaks a stats list before "by" and keeps the by clause together', () => {
      expect(
        fmt('| stats count, dc(user) as users, sum(bytes) as total_bytes by host, source', {
          printWidth: 40,
        }),
      ).toBe(
        lines(
          '| stats count,',
          '    dc(user) as users,',
          '    sum(bytes) as total_bytes',
          '    by host, source',
        ),
      );
    });

    it('does not break lists in other commands', () => {
      const input = '| table aaaaaaaa, bbbbbbbbb, ccccccccc, ddddddddd, eeeeeeeee';
      expect(fmt(input, { printWidth: 30 })).toBe(input);
    });
  });

  describe('clause breaks', () => {
    it('breaks a long tstats before from, where and by', () => {
      expect(
        fmt('| tstats count from datamodel=Web where Web.status=500 by Web.src', {
          printWidth: 40,
        }),
      ).toBe(
        lines(
          '| tstats count',
          '    from datamodel=Web',
          '    where Web.status=500',
          '    by Web.src',
        ),
      );
    });

    it('breaks before by/over/where in commands outside the list families', () => {
      expect(fmt('| top limit=20 user_name by host_name', { printWidth: 30 })).toBe(
        lines('| top limit=20 user_name', '    by host_name'),
      );
      expect(fmt('| xyseries host_name over status by count', { printWidth: 30 })).toBe(
        lines('| xyseries host_name', '    over status', '    by count'),
      );
    });

    it('only breaks before from in tstats', () => {
      const input = '| inputlookup accounts.csv from earlier_lookup';
      expect(fmt(input, { printWidth: 30 })).toBe(input);
    });

    it('never breaks in search, where, eval or fieldformat', () => {
      for (const input of [
        'search index=web by host over status where ok',
        '| where status_code > 500 OR by > 10',
        '| eval label = "x" . by . "y"',
        '| fieldformat label = "x" . where',
      ]) {
        expect(fmt(input, { printWidth: 20 })).toBe(input);
      }
    });

    it('does not break before a keyword next to an operator, or without a gap', () => {
      expect(fmt('| tstats count where by=1 from=2 index=web', { printWidth: 20 })).toBe(
        lines('| tstats count', '    where by=1 from=2 index=web'),
      );
      const tight = '| tstats count(bytes)where index=web';
      expect(fmt(tight, { printWidth: 20 })).toBe(tight);
    });

    it('leaves short commands, and every command when the option is off', () => {
      expect(fmt('| tstats count from datamodel=Web by Web.src')).toBe(
        '| tstats count from datamodel=Web by Web.src',
      );
      const long = '| tstats count from datamodel=Web where Web.status=500 by Web.src';
      expect(fmt(long, { printWidth: 40, breakLongLists: false })).toBe(long);
    });
  });
});

describe('format — fallback and edge cases', () => {
  it.each([
    ['an unclosed bracket', '[search index=b | stats count', 'unclosed-bracket'],
    ['an unclosed paren', '| eval x=if(a, b', 'unclosed-paren'],
    ['a stray "]"', 'search a ] | stats count', 'unexpected-rbracket'],
    ['a stray ")"', 'search a ) | stats count', 'unexpected-rparen'],
  ])('returns the original text unchanged for %s', (_name, input, code) => {
    const result = format(input);
    expect(result.text).toBe(input);
    expect(result.formatted).toBe(false);
    const codes = result.diagnostics.map((d) => d.code);
    expect(codes).toContain(code);
    expect(codes).toContain('not-formatted-unbalanced');
  });

  it('diagnostics never contain query text', () => {
    const secret = 'SECRET_7f3a';
    const result = format(`search ${secret} [search ${secret}`);
    expect(JSON.stringify(result.diagnostics)).not.toContain(secret);
  });

  describe('past the parser diagnostic cap', () => {
    it('200 empty pipe segments still format: missing command names never block', () => {
      const input = 'search a' + ' |'.repeat(200);
      const result = format(input);
      expect(result.formatted).toBe(true);
      expect(result.text).toBe(lines('search a', ...Array<string>(200).fill('|')));
      const codes = result.diagnostics.map((d) => d.code);
      expect(codes.slice(0, -1).every((c) => c === 'missing-command-name')).toBe(true);
      expect(codes.at(-1)).toBe('too-many-diagnostics');
      expect(format(result.text).text).toBe(result.text);
    });

    it('200 stray ")" refuse as unbalanced, not as too many problems', () => {
      const input = ')'.repeat(200);
      const result = format(input);
      expect(result.formatted).toBe(false);
      expect(result.text).toBe(input);
      const codes = result.diagnostics.map((d) => d.code);
      expect(codes[0]).toBe('not-formatted-unbalanced');
      expect(codes).not.toContain('not-formatted-too-many');
    });

    it('a blocking problem after the cap (the 150th) still refuses, as too many problems', () => {
      const input = 'search a' + ' |'.repeat(149) + ' x )' + ' |'.repeat(50);
      const result = format(input);
      expect(result.formatted).toBe(false);
      expect(result.text).toBe(input);
      const codes = result.diagnostics.map((d) => d.code);
      expect(codes[0]).toBe('not-formatted-too-many');
      expect(result.diagnostics[0]?.message).toBe(
        'Not formatted: too many problems to format safely.',
      );
      expect(codes).not.toContain('not-formatted-unbalanced');
      expect(codes).not.toContain('unexpected-rparen'); // it is past the cap, so only counted
    });

    it('the too-many refusal carries no query text', () => {
      const secret = 'SECRET_9b1c';
      const result = format(`search ${secret}` + ' |'.repeat(150) + ` ${secret} )`);
      expect(result.diagnostics[0]?.code).toBe('not-formatted-too-many');
      expect(JSON.stringify(result.diagnostics)).not.toContain(secret);
    });
  });

  it('formats empty and whitespace-only input to the empty string', () => {
    expect(format('')).toEqual({ text: '', formatted: true, diagnostics: [] });
    expect(fmt(' \n\t\r\n ')).toBe('');
  });

  it('keeps hidden and look-alike characters (smart quotes, RLO, NBSP, fullwidth pipe)', () => {
    const input = 'search “quoted” a‮b c d ｜ e | stats count';
    expect(fmt(input)).toBe(lines('search “quoted” a‮b c d ｜ e', '| stats count'));
  });

  it('refuses 10,000 nested "[" and returns them untouched, without throwing', () => {
    const input = '['.repeat(10_000);
    const result = format(input);
    expect(result.text).toBe(input);
    expect(result.formatted).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toContain('depth-limit');
  });

  // 1 MB inputs under coverage instrumentation can take several seconds; these check correctness,
  // not speed (format.perf.test.ts does that), so the timeout only catches a hang.
  const bigInputTimeout = 30_000;

  it(
    'formats a 1 MB single line',
    () => {
      const unit = 'index=main | eval x=if(a>1,"y","n") | stats count by host ';
      const input = unit.repeat(Math.ceil(1_000_000 / unit.length));
      const result = format(input);
      expect(result.formatted).toBe(true);
      expect(significant(result.text)).toEqual(significant(input));
    },
    bigInputTimeout,
  );

  it(
    'formats 1 MB of newlines (a single million-token trivia run)',
    () => {
      expect(fmt('\n'.repeat(1_000_000))).toBe('');
    },
    bigInputTimeout,
  );

  // Each shape drives one input-sized loop (no argument spreads, no recursion over length: see the
  // flatten() regression in parser.test.ts). formatted: true means it didn't throw (that would give
  // internal-error) and the output passed verify().
  const MB = 1_000_000;
  it.each<[string, string, Partial<FormatOptions>]>([
    ['one call with 1M commas', `eval x=f(${','.repeat(MB)})`, { printWidth: 40 }],
    ['one group with 500k words', `search (${'x '.repeat(MB / 2)})`, { printWidth: 40 }],
    ['one subsearch with 500k words', `a [${'x '.repeat(MB / 2)}]`, { printWidth: 40 }],
    ['250k sibling subsearches', '[x] '.repeat(MB / 4), { printWidth: 40 }],
    [
      'a 1 MB stats list with a long by clause',
      `stats ${'count, '.repeat(MB / 14)}by ${'h, '.repeat(MB / 6)}h`,
      { printWidth: 40 },
    ],
    ['250k comment lines', '```c```\n'.repeat(MB / 8), { printWidth: 40 }],
    ['1 MB of re-cased keywords', `stats count ${'by '.repeat(MB / 3)}`, { keywordCase: 'upper' }],
  ])(
    'formats and minifies a 1 MB worst case without throwing: %s',
    (_name, input, options) => {
      const formatted = format(input, options);
      expect(formatted.diagnostics.map((d) => d.code)).toEqual([]);
      expect(formatted.formatted).toBe(true);
      expect(minify(input).formatted).toBe(true);
    },
    bigInputTimeout,
  );

  it('treats a non-string input as empty instead of throwing', () => {
    expect(format(undefined as unknown as string).text).toBe('');
    expect(minify(null as unknown as string).text).toBe('');
  });
});

describe('format — the shared tricky-input corpus', () => {
  const corpus = [...trickyInputCases, ...extraCases].map((c) => [c.name, c.input] as const);

  it.each(corpus)('%s', (_name, input) => {
    const result = format(input);
    expect(result.diagnostics.map((d) => d.code)).not.toContain('verify-failed');
    expect(format(result.text).text).toBe(result.text);
    expect(canonical(result.text, false)).toEqual(canonical(input, false));
    const balanced = !input.startsWith('[search index=b');
    expect(result.formatted).toBe(balanced);
  });
});

describe('normalizeOptions', () => {
  it('returns the defaults for missing or invalid input', () => {
    expect(normalizeOptions(undefined)).toEqual(DEFAULT_FORMAT_OPTIONS);
    expect(normalizeOptions('x')).toEqual(DEFAULT_FORMAT_OPTIONS);
    expect(
      normalizeOptions({
        indent: 3,
        pipePosition: 'middle',
        keywordCase: 'shout',
        breakLongLists: 'yes',
        printWidth: 'wide',
      }),
    ).toEqual(DEFAULT_FORMAT_OPTIONS);
  });

  it('keeps valid values, clamps printWidth and ignores unknown or prototype keys', () => {
    const parsed: unknown = JSON.parse(
      '{"indent":"tab","pipePosition":"lineEnd","keywordCase":"upper","breakLongLists":false,"printWidth":5,"__proto__":{"indent":2},"extra":1}',
    );
    const options = normalizeOptions(parsed);
    expect(options).toEqual({
      indent: 'tab',
      pipePosition: 'lineEnd',
      keywordCase: 'upper',
      breakLongLists: false,
      printWidth: 20,
    });
    expect(normalizeOptions({ printWidth: 99999 }).printWidth).toBe(1000);
    expect(normalizeOptions({ printWidth: 80.7 }).printWidth).toBe(80);
    expect(normalizeOptions({ printWidth: Number.NaN }).printWidth).toBe(100);
  });

  it('has the documented defaults', () => {
    expect(DEFAULT_FORMAT_OPTIONS).toEqual({
      indent: 4,
      pipePosition: 'lineStart',
      keywordCase: 'preserve',
      breakLongLists: true,
      printWidth: 100,
    });
  });
});

describe('minify', () => {
  it('collapses to one line, keeping every gap that existed', () => {
    const result = minify(
      'index=main\n| stats count\n    by host\n| eval x=if(a,"b",c)  ```c```\n',
    );
    expect(result).toEqual({
      text: 'index=main | stats count by host | eval x=if(a,"b",c) ```c```',
      formatted: true,
      diagnostics: [],
    });
  });

  it('undoes format(), apart from the spaces format() put inside block brackets', () => {
    const input = 'index=a | join id [search index=b | fields id] | table id';
    expect(minify(fmt(input)).text).toBe(
      'index=a | join id [ search index=b | fields id ] | table id',
    );
  });
});

describe(
  'format — property-based invariants (CLAUDE.md §5, fast-check, FUZZ_RUNS=' + runs + ')',
  () => {
    const inputs = fc.oneof(anyInput, balancedSpl);

    it(
      '1. meaning preserved: the non-whitespace tokens and gaps are unchanged',
      () => {
        fc.assert(
          fc.property(inputs, formatOptions, (s, options) => {
            const ignoreCase = (options.keywordCase ?? 'preserve') !== 'preserve';
            expect(canonical(format(s, options).text, ignoreCase)).toEqual(
              canonical(s, ignoreCase),
            );
          }),
          { numRuns: runs },
        );
      },
      fuzzTimeout,
    );

    it(
      '2. formatting twice changes nothing: format(format(x)) === format(x)',
      () => {
        fc.assert(
          fc.property(inputs, formatOptions, (s, options) => {
            const once = format(s, options).text;
            expect(format(once, options).text).toBe(once);
          }),
          { numRuns: runs },
        );
      },
      fuzzTimeout,
    );

    it(
      '3. minify round trip: tokens(minify(format(x))) equals tokens(x), ignoring whitespace',
      () => {
        fc.assert(
          fc.property(inputs, formatOptions, (s, options) => {
            const ignoreCase = (options.keywordCase ?? 'preserve') !== 'preserve';
            const minified = minify(format(s, options).text);
            // One line: no NEWLINE tokens (a newline inside an unclosed string is part of the string).
            expect(tokenize(minified.text).some((t) => t.type === 'NEWLINE')).toBe(false);
            expect(canonical(minified.text, ignoreCase)).toEqual(canonical(s, ignoreCase));
          }),
          { numRuns: runs },
        );
      },
      fuzzTimeout,
    );

    it(
      '4. never throws, on any input and options',
      () => {
        fc.assert(
          fc.property(inputs, fc.anything(), (s, options) => {
            expect(() => format(s, options as Partial<FormatOptions>)).not.toThrow();
            expect(() => minify(s)).not.toThrow();
          }),
          { numRuns: runs },
        );
      },
      fuzzTimeout,
    );

    it(
      'balanced input is always formatted: the fallback never hides a printer bug',
      () => {
        fc.assert(
          fc.property(balancedSpl, formatOptions, (s, options) => {
            const result = format(s, options);
            expect(result.diagnostics).toEqual([]);
            expect(result.formatted).toBe(true);
          }),
          { numRuns: runs },
        );
      },
      fuzzTimeout,
    );

    it(
      'no input ever fails verification (verify-failed means a printer bug)',
      () => {
        fc.assert(
          fc.property(inputs, formatOptions, (s, options) => {
            const codes = format(s, options).diagnostics.map((d) => d.code);
            expect(codes).not.toContain('verify-failed');
            expect(codes).not.toContain('internal-error');
            expect(minify(s).formatted).toBe(true);
          }),
          { numRuns: runs },
        );
      },
      fuzzTimeout,
    );
  },
);
