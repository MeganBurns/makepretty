import { isCommandKeyword, tokenize, type Token, type TokenType } from './lexer.js';

export type KeywordCase = 'preserve' | 'upper' | 'lower';

export interface VerifyOptions {
  /** When not `preserve`, by/as/over/where may differ in case (and nothing else may). */
  readonly keywordCase?: KeywordCase;
}

/** `start`/`end` locate the first mismatch in the input. Positions only: never query text. */
export type VerifyResult =
  { readonly ok: true } | { readonly ok: false; start: number; end: number };

/**
 * The formatter's safety check (CLAUDE.md §5 invariant 1, docs/adr/0010-formatter-safety.md).
 * Context-free, linear, no recursion. Both texts are re-lexed and must have:
 *
 * 1. The same non-whitespace tokens (COMMENT included), equal by type and value. The only allowed
 *    difference is the case of a by/as/over/where KEYWORD, and only when keywordCase isn't preserve.
 * 2. The same gaps: between any two consecutive non-whitespace tokens, whitespace is present in the
 *    output exactly where it was in the input, except at structural boundaries (either side of a
 *    `|`, just after `[`, just before `]`), where it may be added or removed. Re-lexing alone
 *    would miss `"x" "y"` → `"x""y"`, which is still two STRING tokens.
 */
export function verify(input: string, output: string, options?: VerifyOptions): VerifyResult {
  return verifyTokens(tokenize(input), input.length, output, options);
}

/**
 * verify() for an input that is already lexed (format() has its tokens), so it isn't lexed twice.
 * `inputTokens` must be `tokenize(input)` and `inputLength` its length.
 */
export function verifyTokens(
  inputTokens: readonly Token[],
  inputLength: number,
  output: string,
  options?: VerifyOptions,
): VerifyResult {
  const allowCase = options?.keywordCase !== undefined && options.keywordCase !== 'preserve';
  const a = inputTokens;
  const b = tokenize(output);
  let i = 0;
  let j = 0;
  let prevType: TokenType | null = null;
  for (;;) {
    const iNext = skipWhitespace(a, i);
    const jNext = skipWhitespace(b, j);
    const aGap = iNext > i;
    const bGap = jNext > j;
    i = iNext;
    j = jNext;
    const x = a[i];
    const y = b[j];
    if (x === undefined || y === undefined) {
      if (x === undefined && y === undefined) return { ok: true };
      return x === undefined
        ? { ok: false, start: inputLength, end: inputLength }
        : { ok: false, start: x.start, end: x.end };
    }
    if (x.type !== y.type || !sameValue(x, y, allowCase)) {
      return { ok: false, start: x.start, end: x.end };
    }
    if (prevType !== null && aGap !== bGap && !isStructural(prevType, x.type)) {
      return { ok: false, start: x.start, end: x.end };
    }
    prevType = x.type;
    i += 1;
    j += 1;
  }
}

/** Boundaries where whitespace may be freely added or removed (shared with the printer). */
export function isStructural(prev: TokenType, next: TokenType): boolean {
  return prev === 'PIPE' || next === 'PIPE' || prev === 'LBRACKET' || next === 'RBRACKET';
}

/** Index of the first non-whitespace token at or after `from` (or tokens.length). */
function skipWhitespace(tokens: readonly Token[], from: number): number {
  let k = from;
  for (;;) {
    const t = tokens[k];
    if (t === undefined || (t.type !== 'WHITESPACE' && t.type !== 'NEWLINE')) return k;
    k += 1;
  }
}

function sameValue(x: Token, y: Token, allowCase: boolean): boolean {
  if (x.value === y.value) return true;
  if (!allowCase || x.type !== 'KEYWORD') return false;
  const lower = x.value.toLowerCase();
  return lower === y.value.toLowerCase() && isCommandKeyword(lower);
}
