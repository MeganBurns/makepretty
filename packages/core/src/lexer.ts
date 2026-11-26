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

export function tokenize(input: string): Token[] {
  void input;
  throw new Error('not implemented');
}
