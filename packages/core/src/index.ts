/**
 * Formatting style version. Separate from the app version: bump it whenever a change alters
 * formatted output for existing fixtures (CLAUDE.md §5 "Formatting style is versioned").
 */
export const STYLE_VERSION = 1;

export type { CommandCategory, SplCommand } from './commands.js';
export { getCommand, isCommand, commandsByCategory, DICTIONARY_VERSION } from './commands.js';

export type { Token, TokenType } from './lexer.js';
export { tokenize } from './lexer.js';

export type { HiddenCharMatch } from './hidden-chars.js';
export { findHiddenChars, isInvisible } from './hidden-chars.js';

export type {
  Command,
  Diagnostic,
  DiagnosticCode,
  ReportedCode,
  FuncCall,
  Group,
  Node,
  ParseResult,
  Pipeline,
  Subsearch,
} from './parser.js';
export { parse, flatten, isToken, MAX_DEPTH, MAX_DIAGNOSTICS } from './parser.js';

export type {
  FormatDiagnostic,
  FormatDiagnosticCode,
  FormatOptions,
  FormatResult,
  IndentOption,
  PipePosition,
} from './format.js';
export {
  format,
  minify,
  normalizeOptions,
  DEFAULT_FORMAT_OPTIONS,
  MIN_PRINT_WIDTH,
  MAX_PRINT_WIDTH,
} from './format.js';

export type { KeywordCase, VerifyOptions, VerifyResult } from './verify.js';
export { verify } from './verify.js';

export { escapeHtml } from './escape.js';
