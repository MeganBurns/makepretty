import fc from 'fast-check';
import type { FormatOptions } from '../format.js';

// Shared fast-check arbitraries for the parser and formatter property tests. Test-only (see
// tricky-inputs.ts): excluded from the core build and from coverage.

/**
 * SPL-shaped fragments joined at random, so structure (pipes, brackets, calls, commas, quotes,
 * comments) shows up far more often than in uniformly random strings. Mostly unbalanced, so most
 * of these exercise the formatter's refusal path.
 */
const fragment = fc.constantFrom(
  '|',
  '[',
  ']',
  '(',
  ')',
  ',',
  ' ',
  '\n',
  '\r\n',
  'eval ',
  'search ',
  'stats ',
  'where ',
  'if',
  'f(',
  'x=1',
  'AND',
  '"a|b]"',
  "'f'",
  '`m(1)`',
  '```c```',
  '$tok$',
  'by',
);

export const splish = fc.array(fragment, { maxLength: 200 }).map((parts) => parts.join(''));

/** Random, binary and SPL-shaped strings: for "never throws" style properties. */
export const anyInput = fc.oneof(
  fc.string({ maxLength: 2000 }),
  fc.string({ unit: 'binary', maxLength: 2000 }),
  splish,
);

// ---- Balanced, grammar-shaped SPL: brackets and parens always pair up, so format() must succeed.

/** A run of whitespace: none, a space, several, a tab, or a newline (any of which may be dropped). */
const ws = fc.constantFrom('', ' ', ' ', ' ', '  ', '\t', '\n', ' \n  ', '\r\n');
const ws1 = fc.constantFrom(' ', ' ', '  ', '\t', '\n', '\r\n ');

const atom = fc.constantFrom(
  'x',
  'host',
  'status',
  '200',
  '3.14',
  'web*',
  '10.0.0.1',
  '"a | b ] c"',
  '"he said \\"hi\\""',
  "'field name'",
  '`macro(1,"x")`',
  '$tok$',
  'earliest=-24h@h',
  'AND',
  'OR',
  'NOT',
  'and',
  'by',
  'BY',
  'as',
  'As',
  'over',
  'OUTPUT',
  'a_very_long_field_name_to_push_lines_past_the_print_width',
  '"a long string literal that also helps lists overflow"',
);
const op = fc.constantFrom('=', '!=', '>', '>=', '<', '.', '+', '-', '*', '/', '%', '==');
const comment = fc.constantFrom('```c```', '```a longer comment```');
const commandName = fc.constantFrom(
  'search',
  'eval',
  'stats',
  'eventstats',
  'tstats',
  'chart',
  'timechart',
  'where',
  'table',
  'fields',
  'rename',
  'lookup',
  'join',
  'append',
  'rex',
  'fieldformat',
  'unknowncmd',
  '`my_macro`',
  'makeresults',
);
const funcName = fc.constantFrom('if', 'case', 'count', 'coalesce', 'sum', 'eval', 'null', 'f');

interface Tie {
  pipeline: string;
  command: string;
  expr: string;
  term: string;
}

const tie = fc.letrec<Tie>((tie) => {
  // letrec's lookup is typed `unknown`; every entry here is a string arbitrary.
  const rec = (key: keyof Tie): fc.Arbitrary<string> => tie(key) as fc.Arbitrary<string>;
  return {
    term: fc.oneof(
      { depthSize: 'small', withCrossShrink: true },
      atom,
      atom,
      atom,
      comment,
      fc.tuple(atom, op, atom).map(([a, o, b]) => a + o + b),
      fc
        .tuple(funcName, fc.array(fc.tuple(ws, rec('expr'), ws), { maxLength: 6 }))
        .map(([name, args]) => `${name}(${args.map(([a, e, b]) => a + e + b).join(',')})`),
      fc.tuple(ws, rec('expr'), ws).map(([a, e, b]) => `(${a}${e}${b})`),
      fc.tuple(ws, rec('pipeline'), ws).map(([a, p, b]) => `[${a}${p}${b}]`),
    ),
    expr: fc
      // No empty separator: two terms touching can lex as something else entirely (```c``` then
      // `m` is a four-backtick comment close and an unclosed macro), which isn't balanced any more.
      // Tight adjacency is still covered by operators (a=b) and call arguments (f(a,b)).
      .array(fc.tuple(rec('term'), fc.constantFrom(' ', ' ', '\n', ', ', ',', ' , ')), {
        minLength: 1,
        maxLength: 6,
      })
      .map((parts) =>
        parts
          .map(([t, sep], i) => (i === parts.length - 1 ? t : t + sep))
          .join('')
          // A separator ending the expression would leave a trailing comma; that's fine SPL-wise
          // but keep expressions tidy so the shapes stay realistic.
          .trimEnd(),
      ),
    command: fc
      .tuple(commandName, ws1, fc.array(fc.tuple(rec('term'), ws), { maxLength: 8 }))
      .map(
        ([name, gap, args]) => name + gap + args.map(([t, w]) => t + (w === '' ? ' ' : w)).join(''),
      ),
    pipeline: fc
      .tuple(
        fc.boolean(),
        fc.array(fc.tuple(ws, fc.option(comment, { freq: 4 }), ws, rec('command')), {
          minLength: 1,
          maxLength: 5,
        }),
      )
      .map(([leadingPipe, cmds]) =>
        cmds
          .map(([a, c, b, cmd], i) => (i === 0 && !leadingPipe ? '' : `${a}${c ?? ''}${b}| `) + cmd)
          .join(''),
      ),
  };
});

/** Balanced SPL-shaped queries (every bracket and paren pairs up). */
export const balancedSpl = tie.pipeline;

export const formatOptions: fc.Arbitrary<Partial<FormatOptions>> = fc.record(
  {
    indent: fc.constantFrom(2 as const, 4 as const, 'tab' as const),
    pipePosition: fc.constantFrom('lineStart' as const, 'lineEnd' as const),
    keywordCase: fc.constantFrom('preserve' as const, 'upper' as const, 'lower' as const),
    breakLongLists: fc.boolean(),
    printWidth: fc.constantFrom(20, 40, 60, 100, 160),
  },
  { requiredKeys: [] },
);
