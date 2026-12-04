import process from 'node:process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { tokenize, type Token } from './lexer.js';
import {
  MAX_DEPTH,
  MAX_DIAGNOSTICS,
  flatten,
  isToken,
  parse,
  type Command,
  type Diagnostic,
  type DiagnosticCode,
  type FuncCall,
  type Node,
  type Pipeline,
} from './parser.js';
import { anyInput } from './test-support/spl-arbitraries.js';
import { extraCases, trickyInputCases } from './test-support/tricky-inputs.js';

const runs = Number(process.env.FUZZ_RUNS) || 100;

/**
 * Compact rendering of a tree, so expected trees stay readable (docs/adr/0008-parser-tree.md):
 * - token: `·` WHITESPACE, `⏎` NEWLINE, anything else its verbatim value
 * - command: `C(first lead[…] | pre[…] NAME: args…)`, where NAME is the name token's value,
 *   `search*` for an implicit search, or `<none>` for a missing name
 * - subsearch: `[ pipeline ]`, call: `name( seg , seg )`, group: `( children )`;
 *   an unclosed container ends with `…` instead of its closer
 */
function showToken(t: Token): string {
  if (t.type === 'WHITESPACE') return '·';
  if (t.type === 'NEWLINE') return '⏎';
  return t.value;
}

function showNodes(nodes: readonly Node[]): string {
  return nodes.map(showNode).join(' ');
}

function showNode(n: Node): string {
  if (isToken(n)) return showToken(n);
  const close = n.close ? n.close.value : '…';
  switch (n.kind) {
    case 'subsearch':
      return `[ ${show(n.pipeline)} ${close}`;
    case 'call':
      return `${n.name.value}( ${n.args.map(showNodes).join(' , ')} ${close}`;
    case 'group':
      return `( ${showNodes(n.children)} ${close}`;
  }
}

function showCommand(c: Command): string {
  const parts: string[] = [];
  if (c.isFirst) parts.push('first');
  if (c.leading.length > 0) parts.push(`lead[${showNodes(c.leading)}]`);
  if (c.pipe) parts.push('|');
  if (c.beforeName.length > 0) parts.push(`pre[${showNodes(c.beforeName)}]`);
  const name = c.nameToken ? c.nameToken.value : c.name === 'search' ? 'search*' : '<none>';
  parts.push(`${name}:`);
  if (c.args.length > 0) parts.push(showNodes(c.args));
  return `C(${parts.join(' ')})`;
}

function show(p: Pipeline): string {
  return p.map(showCommand).join(' ');
}

function codes(input: string): DiagnosticCode[] {
  return parse(tokenize(input)).diagnostics.map((d) => d.code);
}

/** Maximum container nesting depth (Subsearch / FuncCall / Group) in a pipeline. */
function depthOf(p: Pipeline): number {
  let max = 0;
  const visit = (nodes: readonly Node[], d: number): void => {
    for (const n of nodes) {
      if (isToken(n)) continue;
      max = Math.max(max, d + 1);
      if (n.kind === 'subsearch') n.pipeline.forEach((c) => visit(c.args, d + 1));
      else if (n.kind === 'call') n.args.forEach((seg) => visit(seg, d + 1));
      else visit(n.children, d + 1);
    }
  };
  p.forEach((c) => visit(c.args, 0));
  return max;
}

function expectLossless(input: string): void {
  const tokens = tokenize(input);
  expect(flatten(parse(tokens).pipeline)).toEqual(tokens);
}

function expectWellFormedDiagnostics(diags: readonly Diagnostic[], length: number): void {
  expect(diags.length).toBeLessThanOrEqual(MAX_DIAGNOSTICS + 1);
  for (const d of diags) {
    expect(d.start).toBeGreaterThanOrEqual(0);
    expect(d.end).toBeGreaterThanOrEqual(d.start);
    expect(d.end).toBeLessThanOrEqual(length);
  }
}

interface TreeCase {
  readonly name: string;
  readonly input: string;
  readonly expected: string;
}

// The expected trees approved in the Step 2.1 plan (docs/adr/0008-parser-tree.md).
const treeCases: TreeCase[] = [
  {
    name: 'pipe inside quotes is not structural; space before a pipe leads the next command',
    input: 'index=main "error | timeout" | stats count',
    expected:
      'C(first search*: index = main · "error | timeout") C(lead[·] | pre[·] stats: · count)',
  },
  {
    name: 'leading pipe on the first command, trailing inline comment',
    input: '| makeresults ```inline comment```',
    expected: 'C(first | pre[·] makeresults: · ```inline comment```)',
  },
  {
    name: 'a leading pipe is still found after a header comment',
    input: '```header```\n| makeresults',
    expected: 'C(first lead[```header``` ⏎] | pre[·] makeresults:)',
  },
  {
    name: "explicit search; lowercase 'and' is a plain term",
    input: 'search error and timeout',
    expected: 'C(first search: · error · and · timeout)',
  },
  {
    name: 'a non-command first word is an implicit search',
    input: 'error | stats count',
    expected: 'C(first search*: error) C(lead[·] | pre[·] stats: · count)',
  },
  {
    name: 'eval with nested if() and null() calls, single-quoted field, comma-split args',
    input: "eval score=if(a>1 AND b!=2, 'field name' + 1, null())",
    expected:
      "C(first eval: · score = if( a > 1 · AND · b != 2 , · 'field name' · + · 1 , · null(  ) ))",
  },
  {
    name: 'case() list with a zero-arg true() call',
    input: 'eval x=case(s>=500,"err", s>=400,"warn", true(),"ok")',
    expected:
      'C(first eval: · x = case( s >= 500 , "err" , · s >= 400 , "warn" , · true(  ) , "ok" ))',
  },
  {
    name: 'two levels of nested subsearches, each with its own pipeline',
    input: 'index=a [search index=b [search index=c | fields id] | fields id]',
    expected:
      'C(first search*: index = a · [ C(first search: · index = b · [ C(first search: · index = c) ' +
      'C(lead[·] | pre[·] fields: · id) ]) C(lead[·] | pre[·] fields: · id) ])',
  },
  {
    name: 'bare parentheses after NOT are a Group, not a call',
    input: 'user.name=alice src_ip=10.0.0.1 NOT (status=200 OR status=304)',
    expected:
      'C(first search*: user . name = alice · src_ip = 10.0.0.1 · NOT · ( status = 200 · OR · status = 304 ))',
  },
  {
    name: 'rex regex is one STRING: no structure, no diagnostics',
    input: 'rex field=_raw "(?<user>[^|\\]]+)\\|"',
    expected: 'C(first rex: · field = _raw · "(?<user>[^|\\]]+)\\|")',
  },
  {
    name: 'macros are opaque; a macro can be a command name',
    input: '`my_macro(1,"x")` | `comment("explain this")`',
    expected: 'C(first search*: `my_macro(1,"x")`) C(lead[·] | pre[·] `comment("explain this")`:)',
  },
  {
    name: 'a comment between pipes leads the next command',
    input: 'index=a\n```why```\n| stats count',
    expected: 'C(first search*: index = a) C(lead[⏎ ```why``` ⏎] | pre[·] stats: · count)',
  },
  {
    name: 'leading pipe inside a subsearch',
    input: '[| inputlookup x]',
    expected: 'C(first search*: [ C(first | pre[·] inputlookup: · x) ])',
  },
  {
    name: "'where' is a KEYWORD token but still a command name after a pipe",
    input: '| where x>1',
    expected: 'C(first | pre[·] where: · x > 1)',
  },
  {
    name: 'dictionary rule: a known command followed by = is a search term, not a command',
    input: 'search=foo',
    expected: 'C(first search*: search = foo)',
  },
  {
    name: 'a call name must touch its "(": with whitespace it is a Group',
    input: 'eval x=if (a,b)',
    expected: 'C(first eval: · x = if · ( a , b ))',
  },
  {
    name: 'a call can contain a subsearch, and a subsearch a call',
    input: 'eval x=f([| makeresults | eval y=g(1)])',
    expected:
      'C(first eval: · x = f( [ C(first | pre[·] makeresults:) C(lead[·] | pre[·] eval: · y = g( 1 )) ] ))',
  },
  {
    name: 'commas at command level are plain tokens',
    input: '| table a, b',
    expected: 'C(first | pre[·] table: · a , · b)',
  },
  { name: 'empty input is an empty pipeline', input: '', expected: '' },
  {
    name: 'whitespace-only input is one implicit search holding the trivia',
    input: '  \n',
    expected: 'C(first lead[· ⏎] search*:)',
  },
  {
    name: 'comment-only input is one implicit search holding the trivia',
    input: '```only a comment```',
    expected: 'C(first lead[```only a comment```] search*:)',
  },
  { name: 'empty subsearch', input: '[]', expected: 'C(first search*: [  ])' },
  {
    name: 'trailing trivia stays in the last command (end of input and before "]")',
    input: '[ a ] \n',
    expected: 'C(first search*: [ C(first lead[·] search*: a ·) ] · ⏎)',
  },
  {
    name: 'CRLF line endings',
    input: 'search a\r\n| stats count',
    expected: 'C(first search: · a) C(lead[⏎] | pre[·] stats: · count)',
  },
];

interface DiagCase {
  readonly name: string;
  readonly input: string;
  readonly expected: string;
  readonly diagnostics: readonly { code: DiagnosticCode; start: number; end: number }[];
}

const diagCases: DiagCase[] = [
  {
    name: 'unclosed subsearch',
    input: 'index=a [search b',
    expected: 'C(first search*: index = a · [ C(first search: · b) …)',
    diagnostics: [{ code: 'unclosed-bracket', start: 8, end: 9 }],
  },
  {
    name: 'stray ")" stays a plain token',
    input: 'x | y)',
    expected: 'C(first search*: x) C(lead[·] | pre[·] y: ))',
    diagnostics: [{ code: 'unexpected-rparen', start: 5, end: 6 }],
  },
  {
    name: 'stray "]" stays a plain token',
    input: 'a ]',
    expected: 'C(first search*: a · ])',
    diagnostics: [{ code: 'unexpected-rbracket', start: 2, end: 3 }],
  },
  {
    name: 'a pipe closes open parens (unclosed), then starts the next command',
    input: 'eval x=if(a | stats',
    expected: 'C(first eval: · x = if( a · …) C(| pre[·] stats:)',
    diagnostics: [{ code: 'unclosed-paren', start: 9, end: 10 }],
  },
  {
    name: '"]" closes open parens (unclosed), then closes its subsearch',
    input: '[eval x=(a]',
    expected: 'C(first search*: [ C(first eval: · x = ( a …) ])',
    diagnostics: [{ code: 'unclosed-paren', start: 8, end: 9 }],
  },
  {
    name: '")" never closes a subsearch',
    input: '[a)]',
    expected: 'C(first search*: [ C(first search*: a )) ])',
    diagnostics: [{ code: 'unexpected-rparen', start: 2, end: 3 }],
  },
  {
    name: '"]" with only parens open (no subsearch) is stray inside the paren',
    input: 'f(a]',
    expected: 'C(first search*: f( a ] …)',
    diagnostics: [
      { code: 'unclosed-paren', start: 1, end: 2 },
      { code: 'unexpected-rbracket', start: 3, end: 4 },
    ],
  },
  {
    name: 'two pipes in a row: the first command has no name',
    input: '| |',
    expected: 'C(first | <none>:) C(lead[·] | <none>:)',
    diagnostics: [
      { code: 'missing-command-name', start: 0, end: 1 },
      { code: 'missing-command-name', start: 2, end: 3 },
    ],
  },
  {
    name: 'trailing pipe',
    input: 'a |',
    expected: 'C(first search*: a) C(lead[·] | <none>:)',
    diagnostics: [{ code: 'missing-command-name', start: 2, end: 3 }],
  },
  {
    name: 'a pipe followed by a non-name token: the token becomes an arg',
    input: '| "x"',
    expected: 'C(first | pre[·] <none>: "x")',
    diagnostics: [{ code: 'missing-command-name', start: 0, end: 1 }],
  },
  {
    name: 'a pipe followed by a subsearch: the subsearch is still parsed',
    input: '| [a]',
    expected: 'C(first | pre[·] <none>: [ C(first search*: a) ])',
    diagnostics: [{ code: 'missing-command-name', start: 0, end: 1 }],
  },
];

describe('parser / parse', () => {
  describe.each(treeCases)('$name', ({ input, expected }) => {
    it('builds the expected tree, with no diagnostics, losslessly', () => {
      const result = parse(tokenize(input));
      expect(show(result.pipeline)).toBe(expected);
      expect(result.diagnostics).toEqual([]);
      expectLossless(input);
    });
  });

  describe.each(diagCases)('$name', ({ input, expected, diagnostics }) => {
    it('recovers with the expected tree and diagnostics, losslessly', () => {
      const result = parse(tokenize(input));
      expect(show(result.pipeline)).toBe(expected);
      expect(result.diagnostics.map(({ code, start, end }) => ({ code, start, end }))).toEqual(
        diagnostics,
      );
      expectLossless(input);
    });
  });

  describe('command fields', () => {
    it('sets name, nameToken and isFirst', () => {
      const [first, second] = parse(tokenize('error | STATS count')).pipeline;
      expect(first).toMatchObject({ isFirst: true, name: 'search', nameToken: null, pipe: null });
      expect(second).toMatchObject({ isFirst: false, name: 'STATS' });
      expect(second?.nameToken?.value).toBe('STATS');
      expect(second?.pipe?.value).toBe('|');
    });

    it('FuncCall keeps args.length === commas.length + 1', () => {
      const [cmd] = parse(tokenize('eval x=f(), y=g(a,b,c)')).pipeline;
      const calls = (cmd?.args ?? []).filter(
        (n): n is FuncCall => !isToken(n) && n.kind === 'call',
      );
      expect(calls).toHaveLength(2);
      for (const call of calls) {
        expect(call.args.length).toBe(call.commas.length + 1);
      }
    });

    it('diagnostic messages never contain query text', () => {
      const secret = 'SECRET_VALUE_42';
      const { diagnostics } = parse(tokenize(`${secret} [ ( ) ) ] ] | | ${secret}(`));
      expect(diagnostics.length).toBeGreaterThan(0);
      for (const d of diagnostics) expect(d.message).not.toContain(secret);
    });
  });

  describe('depth limit (MAX_DEPTH = 50)', () => {
    it('10,000 nested "[": 50 subsearches, the rest plain, one depth-limit diagnostic', () => {
      const input = '['.repeat(10_000);
      let result = parse([]);
      expect(() => {
        result = parse(tokenize(input));
      }).not.toThrow();
      expect(depthOf(result.pipeline)).toBe(MAX_DEPTH);
      const c = result.diagnostics.map((d) => d.code);
      expect(c.filter((x) => x === 'depth-limit')).toHaveLength(1);
      expect(c.filter((x) => x === 'unclosed-bracket')).toHaveLength(MAX_DEPTH);
      expect(result.diagnostics.find((d) => d.code === 'depth-limit')).toMatchObject({
        start: MAX_DEPTH,
        end: MAX_DEPTH + 1,
      });
      expectLossless(input);
    });

    it('10,000 nested "(": 50 groups, the rest plain, one depth-limit diagnostic', () => {
      const input = '('.repeat(10_000);
      const result = parse(tokenize(input));
      expect(depthOf(result.pipeline)).toBe(MAX_DEPTH);
      const c = result.diagnostics.map((d) => d.code);
      expect(c.filter((x) => x === 'depth-limit')).toHaveLength(1);
      expect(c.filter((x) => x === 'unclosed-paren')).toHaveLength(MAX_DEPTH);
      expectLossless(input);
    });

    it('10,000 nested calls f(f(f(… do not overflow the stack', () => {
      const input = 'f('.repeat(10_000) + ')'.repeat(10_000);
      const result = parse(tokenize(input));
      expect(depthOf(result.pipeline)).toBe(MAX_DEPTH);
      expect(result.diagnostics.map((d) => d.code)).toEqual(['depth-limit']);
      expectLossless(input);
    });

    it('balanced 10,000 "[" + 10,000 "]": every container closes, only depth-limit', () => {
      const input = '['.repeat(10_000) + ']'.repeat(10_000);
      const result = parse(tokenize(input));
      expect(depthOf(result.pipeline)).toBe(MAX_DEPTH);
      expect(result.diagnostics.map((d) => d.code)).toEqual(['depth-limit']);
      expectLossless(input);
    });

    it('a pipe inside the overflow region is plain; parsing resumes after it closes', () => {
      const input = '['.repeat(51) + '| x' + ']'.repeat(51) + ' | stats count';
      const result = parse(tokenize(input));
      expect(result.diagnostics.map((d) => d.code)).toEqual(['depth-limit']);
      expect(result.pipeline).toHaveLength(2);
      expect(result.pipeline[1]?.name).toBe('stats');
      expectLossless(input);
    });

    it('exactly 50 levels is fine; 51 is not', () => {
      expect(codes('['.repeat(50) + ']'.repeat(50))).toEqual([]);
      expect(codes('['.repeat(51) + ']'.repeat(51))).toEqual(['depth-limit']);
    });
  });

  describe('diagnostic cap', () => {
    it(`stops at ${MAX_DIAGNOSTICS} plus one too-many-diagnostics entry`, () => {
      const input = ')'.repeat(1000);
      const { diagnostics } = parse(tokenize(input));
      expect(diagnostics).toHaveLength(MAX_DIAGNOSTICS + 1);
      expect(diagnostics.at(-1)?.code).toBe('too-many-diagnostics');
      expect(diagnostics.slice(0, -1).every((d) => d.code === 'unexpected-rparen')).toBe(true);
      expectLossless(input);
    });

    it('the final entry counts the omitted problems and points at the first one', () => {
      const { diagnostics } = parse(tokenize(')'.repeat(1000)));
      const last = diagnostics.at(-1);
      expect(last?.message).toBe(
        `...and 900 more problems (only the first ${MAX_DIAGNOSTICS} are listed).`,
      );
      expect(last?.start).toBe(MAX_DIAGNOSTICS);
      expect(last?.end).toBe(MAX_DIAGNOSTICS + 1);
    });

    it(`exactly ${MAX_DIAGNOSTICS} problems: no summary entry; one more: "1 more problem"`, () => {
      const atCap = parse(tokenize(')'.repeat(MAX_DIAGNOSTICS))).diagnostics;
      expect(atCap).toHaveLength(MAX_DIAGNOSTICS);
      expect(atCap.some((d) => d.code === 'too-many-diagnostics')).toBe(false);

      const over = parse(tokenize(')'.repeat(MAX_DIAGNOSTICS + 1))).diagnostics;
      expect(over).toHaveLength(MAX_DIAGNOSTICS + 1);
      expect(over.at(-1)?.code).toBe('too-many-diagnostics');
      expect(over.at(-1)?.message).toMatch(/^\.\.\.and 1 more problem \(/);
    });

    it('the summary message never contains query text', () => {
      const secret = 'hunter2secret';
      const { diagnostics } = parse(tokenize(`${secret} ` + ') '.repeat(500)));
      expect(diagnostics.at(-1)?.code).toBe('too-many-diagnostics');
      expect(diagnostics.every((d) => !d.message.includes(secret))).toBe(true);
    });

    it('diagnostics before the cap are sorted by position', () => {
      const { diagnostics } = parse(tokenize('[ ( a ) ) ] ] [ ('));
      const starts = diagnostics.map((d) => d.start);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
    });

    it('counts omitted problems by kind', () => {
      const none = parse(tokenize(')'.repeat(MAX_DIAGNOSTICS))).omitted;
      expect(Object.values(none).every((n) => n === 0)).toBe(true);

      const parens = parse(tokenize(')'.repeat(1000))).omitted;
      expect(parens['unexpected-rparen']).toBe(900);
      expect(Object.values(parens).reduce((a, b) => a + b, 0)).toBe(900);

      // 105 missing names (the last pipe gets `x`): 100 recorded, 5 omitted; then 3 "]", 2 "(".
      const mixed = parse(
        tokenize('a' + ' |'.repeat(MAX_DIAGNOSTICS + 6) + ' x' + ' ]'.repeat(3) + ' f( g('),
      ).omitted;
      expect(mixed).toEqual({
        'unclosed-bracket': 0,
        'unclosed-paren': 2,
        'unexpected-rbracket': 3,
        'unexpected-rparen': 0,
        'missing-command-name': 5,
        'depth-limit': 0,
      });
    });
  });

  it('flatten() handles a million-token trivia run without overflowing the call stack', () => {
    // Regression: flatten() used push(...cmd.leading), which throws a RangeError this large.
    const tokens = tokenize('\n'.repeat(1_000_000));
    expect(flatten(parse(tokens).pipeline)).toHaveLength(1_000_000);
  }, 30_000); // 1 MB under coverage instrumentation: the timeout only catches a hang.

  describe('lossless on the shared tricky-input corpus', () => {
    it.each([...trickyInputCases, ...extraCases].map((c) => [c.name, c.input] as const))(
      '%s',
      (_name, input) => {
        expectLossless(input);
      },
    );
  });

  describe('property-based invariants (fast-check, FUZZ_RUNS=' + runs + ')', () => {
    const inputs = anyInput;

    it('never throws', () => {
      fc.assert(
        fc.property(inputs, (s) => {
          expect(() => parse(tokenize(s))).not.toThrow();
        }),
        { numRuns: runs },
      );
    });

    it('flatten(parse(tokens)) reproduces the token list exactly', () => {
      fc.assert(
        fc.property(inputs, (s) => {
          const tokens = tokenize(s);
          expect(flatten(parse(tokens).pipeline)).toEqual(tokens);
        }),
        { numRuns: runs },
      );
    });

    it('nesting depth never exceeds MAX_DEPTH, and diagnostics are in range', () => {
      const deep = fc
        .array(fc.constantFrom('[', '(', 'f(', ']', ')', '|', ' a'), { maxLength: 400 })
        .map((parts) => parts.join(''));
      fc.assert(
        fc.property(fc.oneof(inputs, deep), (s) => {
          const { pipeline, diagnostics } = parse(tokenize(s));
          expect(depthOf(pipeline)).toBeLessThanOrEqual(MAX_DEPTH);
          expectWellFormedDiagnostics(diagnostics, s.length);
        }),
        { numRuns: runs },
      );
    });
  });
});
