import { tokenize } from './lexer.js';
import { parse, type DiagnosticCode, type ReportedCode } from './parser.js';
import { DEFAULT_FORMAT_OPTIONS, print, type FormatOptions } from './printer.js';
import { verifyTokens } from './verify.js';

export type { FormatOptions, IndentOption, PipePosition } from './printer.js';
export { DEFAULT_FORMAT_OPTIONS } from './printer.js';

export type FormatDiagnosticCode =
  | DiagnosticCode
  | 'not-formatted-unbalanced'
  | 'not-formatted-too-many'
  | 'verify-failed'
  | 'internal-error';

/** Same shape as the parser's Diagnostic. Messages are fixed text: never query text. */
export interface FormatDiagnostic {
  readonly code: FormatDiagnosticCode;
  readonly message: string;
  readonly start: number;
  readonly end: number;
}

export interface FormatResult {
  /** The formatted text, or the original text unchanged when `formatted` is false. */
  readonly text: string;
  /** True when `text` is verified formatter output; false when it is the original input. */
  readonly formatted: boolean;
  readonly diagnostics: readonly FormatDiagnostic[];
}

export const MIN_PRINT_WIDTH = 20;
export const MAX_PRINT_WIDTH = 1000;

const MESSAGES = {
  'not-formatted-unbalanced':
    "Not formatted: the brackets or parentheses don't balance, or nesting is too deep.",
  'not-formatted-too-many': 'Not formatted: too many problems to format safely.',
  'verify-failed': "Couldn't format safely — please report this query.",
  'internal-error': "Couldn't format safely — please report this query.",
} as const;

/**
 * Formats SPL (CLAUDE.md §5): lex → parse → print → verify. Never throws, and never returns
 * unverified output: on unbalanced input (including a blocking problem past the parser's diagnostic
 * cap), a failed verify() or any internal error it returns the original text unchanged
 * (`formatted: false`) with a diagnostic.
 */
export function format(text: string, options?: Partial<FormatOptions>): FormatResult {
  const input = typeof text === 'string' ? text : '';
  try {
    const opts = normalizeOptions(options);
    const tokens = tokenize(input);
    const { pipeline, diagnostics, omitted } = parse(tokens);
    // Splunk would read unbalanced input differently from any tree we could build, so leave it as
    // written. A missing command name (`a |`) doesn't change the structure, so it's still formatted.
    const blocking = diagnostics.find((d) => isBlocking(d.code));
    if (blocking !== undefined) {
      return refuse(input, [
        diagnostic('not-formatted-unbalanced', blocking.start, blocking.end),
        ...diagnostics,
      ]);
    }
    // The summary entry alone doesn't block, but a blocking problem past the cap does.
    if ((Object.keys(omitted) as ReportedCode[]).some((c) => omitted[c] > 0 && isBlocking(c))) {
      const summary = diagnostics.find((d) => d.code === 'too-many-diagnostics');
      return refuse(input, [
        diagnostic('not-formatted-too-many', summary?.start ?? 0, summary?.end ?? 0),
        ...diagnostics,
      ]);
    }
    const output = print(pipeline, opts);
    const check = verifyTokens(tokens, input.length, output, opts);
    if (!check.ok) {
      return refuse(input, [diagnostic('verify-failed', check.start, check.end), ...diagnostics]);
    }
    return { text: output, formatted: true, diagnostics };
  } catch {
    // The error itself is dropped: its message could contain query text.
    return refuse(input, [diagnostic('internal-error', 0, 0)]);
  }
}

/**
 * Collapses a query to one line: every whitespace run, newlines included, becomes one space, and
 * leading/trailing whitespace goes. No gap is added or removed, and the result is verified like
 * format()'s. Never throws.
 */
export function minify(text: string): FormatResult {
  const input = typeof text === 'string' ? text : '';
  try {
    const parts: string[] = [];
    let gap = false;
    const tokens = tokenize(input);
    for (const t of tokens) {
      if (t.type === 'WHITESPACE' || t.type === 'NEWLINE') {
        gap = true;
        continue;
      }
      if (gap && parts.length > 0) parts.push(' ');
      parts.push(t.value);
      gap = false;
    }
    const output = parts.join('');
    const check = verifyTokens(tokens, input.length, output);
    if (!check.ok) return refuse(input, [diagnostic('verify-failed', check.start, check.end)]);
    return { text: output, formatted: true, diagnostics: [] };
  } catch {
    return refuse(input, [diagnostic('internal-error', 0, 0)]);
  }
}

/**
 * Validates options from an untrusted source (settings import, local storage): only known own keys
 * are read, each value is checked, and anything missing or invalid falls back to its default.
 */
export function normalizeOptions(input: unknown): FormatOptions {
  const d = DEFAULT_FORMAT_OPTIONS;
  if (typeof input !== 'object' || input === null) return { ...d };
  const get = (key: keyof FormatOptions): unknown =>
    Object.hasOwn(input, key) ? (input as Record<string, unknown>)[key] : undefined;

  const indent = get('indent');
  const pipePosition = get('pipePosition');
  const keywordCase = get('keywordCase');
  const breakLongLists = get('breakLongLists');
  const printWidth = get('printWidth');
  return {
    indent: indent === 2 || indent === 4 || indent === 'tab' ? indent : d.indent,
    pipePosition:
      pipePosition === 'lineStart' || pipePosition === 'lineEnd' ? pipePosition : d.pipePosition,
    keywordCase:
      keywordCase === 'preserve' || keywordCase === 'upper' || keywordCase === 'lower'
        ? keywordCase
        : d.keywordCase,
    breakLongLists: typeof breakLongLists === 'boolean' ? breakLongLists : d.breakLongLists,
    printWidth:
      typeof printWidth === 'number' && Number.isFinite(printWidth)
        ? Math.min(MAX_PRINT_WIDTH, Math.max(MIN_PRINT_WIDTH, Math.trunc(printWidth)))
        : d.printWidth,
  };
}

/** Whether a parser problem stops format(): everything that changes structure. */
function isBlocking(code: DiagnosticCode): boolean {
  return code !== 'missing-command-name' && code !== 'too-many-diagnostics';
}

function diagnostic(code: keyof typeof MESSAGES, start: number, end: number): FormatDiagnostic {
  return { code, message: MESSAGES[code], start, end };
}

function refuse(input: string, diagnostics: FormatDiagnostic[]): FormatResult {
  return { text: input, formatted: false, diagnostics };
}
