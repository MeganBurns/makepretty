export type TokenType =
  | 'PIPE'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'STRING'
  | 'QUOTED_FIELD'
  | 'MACRO'
  | 'COMMENT'
  | 'TOKEN_PLACEHOLDER'
  | 'TIME_MODIFIER'
  | 'OPERATOR'
  | 'BOOLEAN'
  | 'KEYWORD'
  | 'NUMBER'
  | 'WORD'
  | 'WHITESPACE'
  | 'NEWLINE'
  | 'UNKNOWN';

export interface Token {
  readonly type: TokenType;
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

const CR = 13;
const LF = 10;
const SPACE = 32;
const TAB = 9;
const PIPE_CHAR = 124;
const LBRACKET_CHAR = 91;
const RBRACKET_CHAR = 93;
const LPAREN_CHAR = 40;
const RPAREN_CHAR = 41;
const COMMA_CHAR = 44;
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;
const BACKSLASH = 92;
const BACKTICK = 96;
const DOLLAR = 36;
const UNDERSCORE = 95;
const ASTERISK = 42;
const DOT = 46;
const AT_SIGN = 64;
const EQUALS = 61;
const BANG = 33;
const LESS_THAN = 60;
const GREATER_THAN = 62;
const PLUS = 43;
const MINUS = 45;
const SLASH = 47;
const PERCENT = 37;

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isWordContinuation(code: number): boolean {
  return isAsciiLetter(code) || isDigit(code) || code === UNDERSCORE || code === ASTERISK;
}

function isPlaceholderContentChar(code: number): boolean {
  return isAsciiLetter(code) || isDigit(code) || code === UNDERSCORE || code === DOT;
}

// Command-syntax keywords (CLAUDE.md §5's KEYWORD list), as distinct from the case-sensitive
// logical operators above. Per Splunk's "Understanding SPL syntax" docs, these may be written
// in any case (see docs/adr/0004-boolean-case.md and docs/adr/0005-keywords.md). `from`/
// `datamodel` are intentionally not included yet — still plain WORD, out of scope for now.
const COMMAND_KEYWORDS = new Set(['by', 'as', 'over', 'where']);

/** True for the case-insensitive command keywords (by, as, over, where), in any case. */
export function isCommandKeyword(value: string): boolean {
  return COMMAND_KEYWORDS.has(value.toLowerCase());
}

// Unlike the keywords above, Splunk's `lookup` command requires OUTPUT/OUTPUTNEW to be written
// in uppercase (docs/adr/0005-keywords.md) — matched by exact value, the same style as the
// BOOLEAN set below, not case-insensitively like COMMAND_KEYWORDS.
const UPPERCASE_ONLY_KEYWORDS = new Set(['OUTPUT', 'OUTPUTNEW']);

/**
 * Scans a `$...$` dashboard token starting at `pos` (which points at the opening `$`).
 * Returns the index right after the closing `$`, or -1 if no valid placeholder is found
 * (a disallowed character or end of input is reached before a closing `$`).
 */
function tryMatchPlaceholder(input: string, pos: number, len: number): number {
  let i = pos + 1;
  while (i < len) {
    const code = input.charCodeAt(i);
    if (code === DOLLAR) {
      return i + 1;
    }
    if (!isPlaceholderContentChar(code)) {
      return -1;
    }
    i += 1;
  }
  return -1;
}

/**
 * Scans a relative-time value (`now`, or `[+-]?digits letters(@letters)?`, e.g. `-7d@d`)
 * starting at `pos`. Returns the end index of the match, or -1 if the value at `pos`
 * doesn't have this shape.
 */
function tryMatchTimeValue(input: string, pos: number, len: number): number {
  if (
    input.charCodeAt(pos) === 110 /* n */ &&
    input.charCodeAt(pos + 1) === 111 /* o */ &&
    input.charCodeAt(pos + 2) === 119 /* w */ &&
    (pos + 3 >= len || !isWordContinuation(input.charCodeAt(pos + 3)))
  ) {
    return pos + 3;
  }

  let i = pos;
  if (i < len && (input.charCodeAt(i) === PLUS || input.charCodeAt(i) === MINUS)) {
    i += 1;
  }

  const digitsStart = i;
  while (i < len && isDigit(input.charCodeAt(i))) {
    i += 1;
  }
  if (i === digitsStart) {
    return -1;
  }

  const unitStart = i;
  while (i < len && isAsciiLetter(input.charCodeAt(i))) {
    i += 1;
  }
  if (i === unitStart) {
    return -1;
  }

  if (i < len && input.charCodeAt(i) === AT_SIGN) {
    const snapStart = i + 1;
    let j = snapStart;
    while (j < len && isAsciiLetter(input.charCodeAt(j))) {
      j += 1;
    }
    if (j > snapStart) {
      i = j;
    }
  }

  return i;
}

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  const len = input.length;
  let pos = 0;

  function push(type: TokenType, start: number, end: number): void {
    tokens.push({ type, value: input.slice(start, end), start, end });
  }

  while (pos < len) {
    const start = pos;
    const ch = input.charCodeAt(pos);

    // Newlines: a CRLF pair is one token; a bare \r or \n is its own token.
    if (ch === CR) {
      pos += input.charCodeAt(pos + 1) === LF ? 2 : 1;
      push('NEWLINE', start, pos);
      continue;
    }
    if (ch === LF) {
      pos += 1;
      push('NEWLINE', start, pos);
      continue;
    }

    // Whitespace: a run of spaces/tabs is one token.
    if (ch === SPACE || ch === TAB) {
      pos += 1;
      while (pos < len) {
        const c2 = input.charCodeAt(pos);
        if (c2 === SPACE || c2 === TAB) {
          pos += 1;
        } else {
          break;
        }
      }
      push('WHITESPACE', start, pos);
      continue;
    }

    // Single-character structural tokens.
    if (ch === PIPE_CHAR) {
      pos += 1;
      push('PIPE', start, pos);
      continue;
    }
    if (ch === LBRACKET_CHAR) {
      pos += 1;
      push('LBRACKET', start, pos);
      continue;
    }
    if (ch === RBRACKET_CHAR) {
      pos += 1;
      push('RBRACKET', start, pos);
      continue;
    }
    if (ch === LPAREN_CHAR) {
      pos += 1;
      push('LPAREN', start, pos);
      continue;
    }
    if (ch === RPAREN_CHAR) {
      pos += 1;
      push('RPAREN', start, pos);
      continue;
    }
    if (ch === COMMA_CHAR) {
      pos += 1;
      push('COMMA', start, pos);
      continue;
    }

    // Double-quoted string: \ escapes the next character unconditionally; unclosed runs to EOF.
    if (ch === DOUBLE_QUOTE) {
      pos += 1;
      while (pos < len) {
        const c2 = input.charCodeAt(pos);
        if (c2 === BACKSLASH) {
          pos += pos + 1 < len ? 2 : 1;
          continue;
        }
        if (c2 === DOUBLE_QUOTE) {
          pos += 1;
          break;
        }
        pos += 1;
      }
      push('STRING', start, pos);
      continue;
    }

    // Single-quoted field reference: same escaping rule as STRING.
    if (ch === SINGLE_QUOTE) {
      pos += 1;
      while (pos < len) {
        const c2 = input.charCodeAt(pos);
        if (c2 === BACKSLASH) {
          pos += pos + 1 < len ? 2 : 1;
          continue;
        }
        if (c2 === SINGLE_QUOTE) {
          pos += 1;
          break;
        }
        pos += 1;
      }
      push('QUOTED_FIELD', start, pos);
      continue;
    }

    // Backtick: a run of 3+ is a COMMENT (closed by the next run of 3+); otherwise a MACRO
    // (closed by a single backtick). Both run to EOF if unclosed.
    if (ch === BACKTICK) {
      let openRun = 0;
      while (pos + openRun < len && input.charCodeAt(pos + openRun) === BACKTICK) {
        openRun += 1;
      }

      if (openRun >= 3) {
        let scan = pos + openRun;
        let closed = false;
        while (scan < len) {
          if (input.charCodeAt(scan) === BACKTICK) {
            let closeRun = 0;
            while (scan + closeRun < len && input.charCodeAt(scan + closeRun) === BACKTICK) {
              closeRun += 1;
            }
            if (closeRun >= 3) {
              scan += closeRun;
              closed = true;
              break;
            }
            scan += closeRun;
          } else {
            scan += 1;
          }
        }
        pos = closed ? scan : len;
        push('COMMENT', start, pos);
        continue;
      }

      pos += 1;
      while (pos < len && input.charCodeAt(pos) !== BACKTICK) {
        // A backtick inside a quoted macro argument (e.g. `comment("it`s here")`) is not the
        // macro's closing tick: skip the balanced "..." span first, same escaping rule as STRING.
        if (input.charCodeAt(pos) === DOUBLE_QUOTE) {
          pos += 1;
          while (pos < len) {
            const c2 = input.charCodeAt(pos);
            if (c2 === BACKSLASH) {
              pos += pos + 1 < len ? 2 : 1;
              continue;
            }
            if (c2 === DOUBLE_QUOTE) {
              pos += 1;
              break;
            }
            pos += 1;
          }
          continue;
        }
        pos += 1;
      }
      if (pos < len) {
        pos += 1;
      }
      push('MACRO', start, pos);
      continue;
    }

    // Dashboard token: $...$. Falls back to a single UNKNOWN char if no closing $ is found.
    if (ch === DOLLAR) {
      const closeIdx = tryMatchPlaceholder(input, pos, len);
      if (closeIdx !== -1) {
        pos = closeIdx;
        push('TOKEN_PLACEHOLDER', start, pos);
        continue;
      }
      pos += 1;
      push('UNKNOWN', start, pos);
      continue;
    }

    // Digit-led run: dots fuse in only when immediately followed by another digit (IP literals).
    // A run with a fused dot is WORD (not NUMBER), since it's no longer a simple numeric literal.
    if (isDigit(ch)) {
      pos += 1;
      let hadDot = false;
      while (pos < len && isDigit(input.charCodeAt(pos))) {
        pos += 1;
      }
      while (
        pos < len &&
        input.charCodeAt(pos) === DOT &&
        pos + 1 < len &&
        isDigit(input.charCodeAt(pos + 1))
      ) {
        hadDot = true;
        pos += 1;
        while (pos < len && isDigit(input.charCodeAt(pos))) {
          pos += 1;
        }
      }
      push(hadDot ? 'WORD' : 'NUMBER', start, pos);
      continue;
    }

    // Letter/underscore-led word.
    if (isAsciiLetter(ch) || ch === UNDERSCORE) {
      pos += 1;
      while (pos < len && isWordContinuation(input.charCodeAt(pos))) {
        pos += 1;
      }
      const wordEnd = pos;
      const value = input.slice(start, wordEnd);

      if (
        (value === 'earliest' || value === 'latest') &&
        wordEnd < len &&
        input.charCodeAt(wordEnd) === EQUALS
      ) {
        const matchEnd = tryMatchTimeValue(input, wordEnd + 1, len);
        if (matchEnd !== -1) {
          pos = matchEnd;
          push('TIME_MODIFIER', start, pos);
          continue;
        }
      }

      if (value === 'AND' || value === 'OR' || value === 'NOT' || value === 'XOR') {
        // Logical operators are case-sensitive: uppercase only (docs/adr/0004-boolean-case.md).
        push('BOOLEAN', start, wordEnd);
      } else if (UPPERCASE_ONLY_KEYWORDS.has(value)) {
        // OUTPUT/OUTPUTNEW: uppercase-only KEYWORD (docs/adr/0005-keywords.md).
        push('KEYWORD', start, wordEnd);
      } else if (isCommandKeyword(value)) {
        // Command keywords (as opposed to logical operators) may be any case
        // (docs/adr/0004-boolean-case.md, docs/adr/0005-keywords.md).
        push('KEYWORD', start, wordEnd);
      } else {
        push('WORD', start, wordEnd);
      }
      continue;
    }

    // Operators: ==, !=, <=, >= are two characters; = < > . + - * / % are one.
    if (ch === EQUALS) {
      pos += input.charCodeAt(pos + 1) === EQUALS ? 2 : 1;
      push('OPERATOR', start, pos);
      continue;
    }
    if (ch === BANG) {
      if (input.charCodeAt(pos + 1) === EQUALS) {
        pos += 2;
        push('OPERATOR', start, pos);
      } else {
        pos += 1;
        push('UNKNOWN', start, pos);
      }
      continue;
    }
    if (ch === LESS_THAN) {
      pos += input.charCodeAt(pos + 1) === EQUALS ? 2 : 1;
      push('OPERATOR', start, pos);
      continue;
    }
    if (ch === GREATER_THAN) {
      pos += input.charCodeAt(pos + 1) === EQUALS ? 2 : 1;
      push('OPERATOR', start, pos);
      continue;
    }
    if (
      ch === DOT ||
      ch === PLUS ||
      ch === MINUS ||
      ch === ASTERISK ||
      ch === SLASH ||
      ch === PERCENT
    ) {
      pos += 1;
      push('OPERATOR', start, pos);
      continue;
    }

    // Everything else: smart quotes, directional/zero-width/NBSP/look-alike characters, lone
    // surrogates, or anything else unrecognized. Always a single UTF-16 code unit.
    pos += 1;
    push('UNKNOWN', start, pos);
  }

  return tokens;
}
