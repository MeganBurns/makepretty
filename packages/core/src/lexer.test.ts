import process from 'node:process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { tokenize } from './lexer.js';
import type { TokenType } from './lexer.js';

/**
 * Conventions encoded by these tests (see CLAUDE.md §5 and docs/playbook.md "Tricky inputs"):
 *
 * - A token's `value` is always `input.slice(start, end)` verbatim: never unescaped, never trimmed.
 *   That's what makes the round-trip invariant below true by construction.
 * - `.` is always an OPERATOR token *except* inside a digit-led run (e.g. an IP-shaped literal like
 *   `10.0.0.1`, or a fused TIME_MODIFIER like `-7d@d`), where it stays fused into the surrounding
 *   WORD/TIME_MODIFIER token. `Web.status` and `user.name` split as WORD `.` WORD; `10.0.0.1` does not
 *   split at all. See docs/adr/0004-boolean-case.md for the related BOOLEAN case-sensitivity decision.
 * - A single backtick span is always MACRO, including `` `comment("...")` `` — the lexer never
 *   special-cases a macro by name. A run of 3+ backticks is COMMENT, up to the next run of 3+ backticks.
 * - `$...$` dashboard tokens are always one TOKEN_PLACEHOLDER, even when they immediately follow
 *   `earliest=`/`latest=` — that key/value pair does NOT fuse into TIME_MODIFIER. Fusion only happens
 *   when the value is a literal relative-time shape (e.g. `-7d@d`, `now`).
 * - Of the KEYWORD list in CLAUDE.md §5 (`by as over output outputnew …`), `by`/`as`/`over`/`where`
 *   are asserted here, case-insensitively (Splunk's "Understanding SPL syntax" docs: command keywords
 *   may be any case — see docs/adr/0004-boolean-case.md). `OUTPUT`/`OUTPUTNEW` are a separate,
 *   case-sensitive KEYWORD match: uppercase only, per Splunk's `lookup` command reference (see
 *   docs/adr/0005-keywords.md) — lowercase `output`/`outputnew` stay plain WORD. `from`/`datamodel`
 *   are still plain WORD — out of scope for now.
 * - Smart quotes, text-direction override characters, zero-width characters, NBSP and fullwidth
 *   look-alikes (CLAUDE.md §6 "Hidden-character tricks") are each scanned as their own single-character
 *   UNKNOWN token when they appear bare in the input, breaking whatever WORD run they'd otherwise merge
 *   into — except when they occur inside an already-open STRING/MACRO/COMMENT span, where that span's
 *   value just includes them unchanged ("never changes meaning" wins over "flag hidden characters").
 */

function typesOf(tokens: readonly { readonly type: TokenType }[]): TokenType[] {
  return tokens.map((t) => t.type);
}

const runs = Number(process.env.FUZZ_RUNS) || 100;

interface Case {
  readonly name: string;
  readonly input: string;
  readonly expected: readonly TokenType[];
}

// The 16 lines from docs/playbook.md "Tricky inputs", minus their trailing `# explanation` comments
// (those comments annotate the playbook's markdown for human readers; they are not part of the SPL).
const trickyInputCases: Case[] = [
  {
    name: 'pipe inside quotes stays inside one STRING token',
    input: 'index=main "error | timeout" | stats count',
    expected: [
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'STRING',
      'WHITESPACE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
    ],
  },
  {
    name: 'bracket inside quotes stays inside one STRING token',
    input: 'search "[not a subsearch]"',
    expected: ['WORD', 'WHITESPACE', 'STRING'],
  },
  {
    name: 'escaped quotes do not terminate the string',
    input: 'eval msg="he said \\"hi\\"" | table msg',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'STRING',
      'WHITESPACE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
    ],
  },
  {
    name: 'unclosed string runs to end of input',
    input: 'search "unclosed',
    expected: ['WORD', 'WHITESPACE', 'STRING'],
  },
  {
    name: 'single-backtick macros, including the comment() macro, by name',
    input: '`my_macro(1,"x")` | `comment("explain this")`',
    expected: ['MACRO', 'WHITESPACE', 'PIPE', 'WHITESPACE', 'MACRO'],
  },
  {
    name: 'triple-backtick inline comment, with a leading pipe',
    input: '| makeresults ```inline comment```',
    expected: ['PIPE', 'WHITESPACE', 'WORD', 'WHITESPACE', 'COMMENT'],
  },
  {
    name: 'dashboard tokens are one TOKEN_PLACEHOLDER each, never fused with the preceding key',
    input: 'index=$idx_tok$ earliest=$time.earliest$',
    expected: [
      'WORD',
      'OPERATOR',
      'TOKEN_PLACEHOLDER',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'TOKEN_PLACEHOLDER',
    ],
  },
  {
    name: 'relative time modifiers fuse key=value; a trailing wildcard stays part of the WORD',
    input: 'earliest=-7d@d latest=now host=web*',
    expected: [
      'TIME_MODIFIER',
      'WHITESPACE',
      'TIME_MODIFIER',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
    ],
  },
  {
    name: 'rex regex argument is copied exactly as one STRING, pipes/brackets and all',
    input: 'rex field=_raw "(?<user>[^|\\]]+)\\|"',
    expected: ['WORD', 'WHITESPACE', 'WORD', 'OPERATOR', 'WORD', 'WHITESPACE', 'STRING'],
  },
  {
    name: 'single-quoted field reference, uppercase AND, comparison and arithmetic operators',
    input: "eval score=if(a>1 AND b!=2, 'field name' + 1, null())",
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'LPAREN',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'WHITESPACE',
      'BOOLEAN',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'COMMA',
      'WHITESPACE',
      'QUOTED_FIELD',
      'WHITESPACE',
      'OPERATOR',
      'WHITESPACE',
      'NUMBER',
      'COMMA',
      'WHITESPACE',
      'WORD',
      'LPAREN',
      'RPAREN',
      'RPAREN',
    ],
  },
  {
    name: 'case() argument list: >=, string literals and a zero-arg function call',
    input: 'eval x=case(s>=500,"err", s>=400,"warn", true(),"ok")',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'LPAREN',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'COMMA',
      'STRING',
      'COMMA',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'COMMA',
      'STRING',
      'COMMA',
      'WHITESPACE',
      'WORD',
      'LPAREN',
      'RPAREN',
      'COMMA',
      'STRING',
      'RPAREN',
    ],
  },
  {
    name: 'dot is the concatenation OPERATOR between a WORD and a STRING',
    input: 'eval full=first." ".last',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'OPERATOR',
      'STRING',
      'OPERATOR',
      'WORD',
    ],
  },
  {
    name: "lowercase 'and' is a plain search term, not BOOLEAN",
    input: 'search error and timeout',
    expected: ['WORD', 'WHITESPACE', 'WORD', 'WHITESPACE', 'WORD', 'WHITESPACE', 'WORD'],
  },
  {
    name: "'by' and 'where' are KEYWORD; 'from'/'datamodel' are WORD for now; dot splits Web.status/Web.src",
    input: '| tstats count from datamodel=Web where Web.status=500 by Web.src',
    expected: [
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
    ],
  },
  {
    name: 'OUTPUT/OUTPUTNEW are KEYWORD only when uppercase; lowercase stays WORD',
    input: 'lookup mylookup id OUTPUT name AS username | lookup other id outputnew city',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
    ],
  },
  {
    name: "lowercase 'output' used as an ordinary field name is WORD, not KEYWORD",
    input: 'eval output=1',
    expected: ['WORD', 'WHITESPACE', 'WORD', 'OPERATOR', 'NUMBER'],
  },
  {
    name: "command keywords are case-insensitive: 'As', 'BY' and 'OVER' are all KEYWORD",
    input: 'stats sum(bytes) As total BY host | chart count OVER host',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'LPAREN',
      'WORD',
      'RPAREN',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'KEYWORD',
      'WHITESPACE',
      'WORD',
    ],
  },
  {
    name: 'two levels of nested subsearch brackets pair correctly',
    input: 'index=a [search index=b [search index=c | fields id] | fields id]',
    expected: [
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'LBRACKET',
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'LBRACKET',
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'RBRACKET',
      'WHITESPACE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
      'RBRACKET',
    ],
  },
  {
    name: 'dotted IP stays one WORD; NOT/OR are BOOLEAN; parens group a boolean expression',
    input: 'user.name=alice src_ip=10.0.0.1 NOT (status=200 OR status=304)',
    expected: [
      'WORD',
      'OPERATOR',
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'WHITESPACE',
      'BOOLEAN',
      'WHITESPACE',
      'LPAREN',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'WHITESPACE',
      'BOOLEAN',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'RPAREN',
    ],
  },
];

// The playbook's "Also:" extras, plus the user's own extra asks (CRLF/tabs, empty/whitespace/comment-only
// input, a leading pipe, hidden characters, 10,000 nested '[').
const extraCases: Case[] = [
  {
    name: 'CRLF is one NEWLINE token with value "\\r\\n"',
    input: 'search a\r\n| stats count',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'NEWLINE',
      'PIPE',
      'WHITESPACE',
      'WORD',
      'WHITESPACE',
      'WORD',
    ],
  },
  {
    name: 'a tab is one WHITESPACE token',
    input: 'eval\tx=1',
    expected: ['WORD', 'WHITESPACE', 'WORD', 'OPERATOR', 'NUMBER'],
  },
  {
    name: 'a leading pipe on the first line is token 0',
    input: '| stats count',
    expected: ['PIPE', 'WHITESPACE', 'WORD', 'WHITESPACE', 'WORD'],
  },
  {
    name: 'an unbalanced opening bracket terminates cleanly, no throw',
    input: '[search index=b',
    expected: ['LBRACKET', 'WORD', 'WHITESPACE', 'WORD', 'OPERATOR', 'WORD'],
  },
  {
    name: 'bare < and <= are OPERATOR too, not just > and >=',
    input: 'eval ok=if(a<5 AND b<=10, 1, 0)',
    expected: [
      'WORD',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'WORD',
      'LPAREN',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'WHITESPACE',
      'BOOLEAN',
      'WHITESPACE',
      'WORD',
      'OPERATOR',
      'NUMBER',
      'COMMA',
      'WHITESPACE',
      'NUMBER',
      'COMMA',
      'WHITESPACE',
      'NUMBER',
      'RPAREN',
    ],
  },
  {
    name: "earliest= with a digit value but no unit letter isn't a relative-time shape, so it stays WORD/OPERATOR/NUMBER",
    input: 'earliest=123 host=foo',
    expected: ['WORD', 'OPERATOR', 'NUMBER', 'WHITESPACE', 'WORD', 'OPERATOR', 'WORD'],
  },
];

describe('lexer / tokenize', () => {
  describe.each(trickyInputCases)('$name', ({ input, expected }) => {
    it('matches the expected token-type sequence', () => {
      expect(typesOf(tokenize(input))).toEqual(expected);
    });
  });

  describe.each(extraCases)('$name', ({ input, expected }) => {
    it('matches the expected token-type sequence', () => {
      expect(typesOf(tokenize(input))).toEqual(expected);
    });
  });

  it("'and' in a plain search term is WORD, never BOOLEAN", () => {
    const tokens = tokenize('search error and timeout');
    expect(tokens[4]?.value).toBe('and');
    expect(tokens[4]?.type).not.toBe('BOOLEAN');
  });

  it('a KEYWORD keeps its original casing in value, only its type is normalized', () => {
    const tokens = tokenize('stats count As total');
    expect(tokens[4]?.type).toBe('KEYWORD');
    expect(tokens[4]?.value).toBe('As');
  });

  it("'earliest=$time.earliest$' does not fuse into TIME_MODIFIER", () => {
    const tokens = tokenize('earliest=$time.earliest$');
    expect(typesOf(tokens)).toEqual(['WORD', 'OPERATOR', 'TOKEN_PLACEHOLDER']);
    expect(tokens[2]?.value).toBe('$time.earliest$');
  });

  it('single-quoted field reference keeps the interior space in one QUOTED_FIELD token', () => {
    const tokens = tokenize("'field name'");
    expect(tokens).toEqual([{ type: 'QUOTED_FIELD', value: "'field name'", start: 0, end: 12 }]);
  });

  it('a trailing lone backslash at end of input does not throw or overrun', () => {
    const input = 'search "unterminated\\';
    expect(() => tokenize(input)).not.toThrow();
    expect(tokenize(input)).toEqual([
      { type: 'WORD', value: 'search', start: 0, end: 6 },
      { type: 'WHITESPACE', value: ' ', start: 6, end: 7 },
      { type: 'STRING', value: '"unterminated\\', start: 7, end: input.length },
    ]);
  });

  it('an escaped quote inside a QUOTED_FIELD does not terminate it', () => {
    const input = "'a\\'b'";
    expect(tokenize(input)).toEqual([
      { type: 'QUOTED_FIELD', value: input, start: 0, end: input.length },
    ]);
  });

  it('a macro-only input is a single MACRO token', () => {
    const input = '`just a macro`';
    expect(tokenize(input)).toEqual([{ type: 'MACRO', value: input, start: 0, end: input.length }]);
  });

  it('a backtick inside a quoted macro argument does not close the macro early', () => {
    const input = '`comment("it`s here")`';
    expect(tokenize(input)).toEqual([{ type: 'MACRO', value: input, start: 0, end: input.length }]);
  });

  it('an escaped quote inside a quoted macro argument does not terminate it early', () => {
    const input = '`comment("say \\"hi\\"")`';
    expect(tokenize(input)).toEqual([{ type: 'MACRO', value: input, start: 0, end: input.length }]);
  });

  it('a short backtick run inside a comment does not close it early', () => {
    const input = '```a``b```';
    expect(tokenize(input)).toEqual([
      { type: 'COMMENT', value: input, start: 0, end: input.length },
    ]);
  });

  it('a comment-only input is a single COMMENT token', () => {
    const input = '```just a comment```';
    expect(tokenize(input)).toEqual([
      { type: 'COMMENT', value: input, start: 0, end: input.length },
    ]);
  });

  it('an unclosed triple-backtick comment runs to end of input', () => {
    const input = '```unclosed';
    expect(tokenize(input)).toEqual([
      { type: 'COMMENT', value: input, start: 0, end: input.length },
    ]);
  });

  it('== tokenizes as one two-character OPERATOR token, not two single =', () => {
    expect(tokenize('a==b')).toEqual([
      { type: 'WORD', value: 'a', start: 0, end: 1 },
      { type: 'OPERATOR', value: '==', start: 1, end: 3 },
      { type: 'WORD', value: 'b', start: 3, end: 4 },
    ]);
  });

  it('empty input tokenizes to an empty array', () => {
    expect(tokenize('')).toEqual([]);
  });

  it('whitespace-only input produces only trivial tokens', () => {
    const tokens = tokenize('   \n\t  ');
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.every((t) => t.type === 'WHITESPACE' || t.type === 'NEWLINE')).toBe(true);
  });

  describe('hidden and look-alike characters (CLAUDE.md §6)', () => {
    it('bare smart quotes are their own UNKNOWN tokens, not STRING delimiters', () => {
      const tokens = tokenize('eval x=“hi”');
      expect(typesOf(tokens)).toEqual([
        'WORD',
        'WHITESPACE',
        'WORD',
        'OPERATOR',
        'UNKNOWN',
        'WORD',
        'UNKNOWN',
      ]);
      expect(tokens[4]?.value).toBe('“');
      expect(tokens[6]?.value).toBe('”');
    });

    it('a zero-width space breaks a WORD run instead of vanishing into it', () => {
      const tokens = tokenize('index​=main');
      expect(typesOf(tokens)).toEqual(['WORD', 'UNKNOWN', 'OPERATOR', 'WORD']);
      expect(tokens[0]?.value).toBe('index');
      expect(tokens[1]?.value).toBe('​');
    });

    it('an Outlook-paste composite of NBSP and a direction-override character survives unchanged', () => {
      const input = 'foo ‮bar';
      const tokens = tokenize(input);
      expect(typesOf(tokens)).toEqual(['WORD', 'UNKNOWN', 'UNKNOWN', 'WORD']);
      expect(tokens.map((t) => t.value).join('')).toBe(input);
    });

    it('a hidden character inside an already-open string is just part of that STRING, unchanged', () => {
      const input = 'eval x="hi​there"';
      const tokens = tokenize(input);
      expect(typesOf(tokens)).toEqual(['WORD', 'WHITESPACE', 'WORD', 'OPERATOR', 'STRING']);
      expect(tokens[4]?.value).toBe('"hi​there"');
    });
  });

  describe('depth and size limits', () => {
    it('10,000 nested "[" produce 10,000 LBRACKET tokens without crashing', () => {
      const input = '['.repeat(10_000);
      const started = Date.now();
      const tokens = tokenize(input);
      const elapsed = Date.now() - started;
      expect(tokens).toHaveLength(10_000);
      expect(tokens.every((t) => t.type === 'LBRACKET')).toBe(true);
      expect(elapsed).toBeLessThan(1000);
    });
    // The 1 MB perf tests (absolute guard + 2 MB/1 MB scaling ratio) live in lexer.perf.test.ts,
    // run only by `npm run test:perf` (no coverage) — see that file for why.
  });

  describe('property-based invariants (fast-check, FUZZ_RUNS=' + runs + ')', () => {
    it('never throws on arbitrary strings', () => {
      fc.assert(
        fc.property(fc.string({ maxLength: 2000 }), (s) => {
          expect(() => tokenize(s)).not.toThrow();
        }),
        { numRuns: runs },
      );
    });

    it('never throws on arbitrary unicode strings (hidden/look-alike characters included)', () => {
      fc.assert(
        fc.property(fc.string({ unit: 'binary', maxLength: 2000 }), (s) => {
          expect(() => tokenize(s)).not.toThrow();
        }),
        { numRuns: runs },
      );
    });

    it('concatenating every token value reproduces the input exactly, with contiguous positions', () => {
      fc.assert(
        fc.property(fc.string({ maxLength: 2000 }), (s) => {
          const tokens = tokenize(s);
          expect(tokens.map((t) => t.value).join('')).toBe(s);
          let pos = 0;
          for (const t of tokens) {
            expect(t.start).toBe(pos);
            expect(t.end).toBe(pos + t.value.length);
            pos = t.end;
          }
          expect(pos).toBe(s.length);
        }),
        { numRuns: runs },
      );
    });

    it('round-trips every hand-written tricky-input case too, not just random noise', () => {
      const corpus = [...trickyInputCases, ...extraCases].map((c) => c.input);
      fc.assert(
        fc.property(fc.constantFrom(...corpus), (s) => {
          const tokens = tokenize(s);
          expect(tokens.map((t) => t.value).join('')).toBe(s);
        }),
        { numRuns: corpus.length },
      );
    });
  });
});
