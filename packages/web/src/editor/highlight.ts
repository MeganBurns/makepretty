// Highlighting adapter (ADR 0006): a plain decoration layer built from core's tokenize(), not a
// second grammar and not a StreamLanguage (tokenize() has no restartable per-line state to plug
// into StreamLanguage's token(stream, state) model, and re-deriving one outside lexer.ts would
// duplicate the lexer's rules instead of reusing them).
import { RangeSetBuilder, StateField, type Extension } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { getCommand, isCommand, tokenize, type Token } from '@makepretty/core';

export interface ClassifyContext {
  /** True when `token` is the first significant token overall, or the first after a PIPE. */
  readonly isCommandPosition: boolean;
}

/**
 * A WORD token is in "command position" if it's the first non-trivial token in the whole
 * stream, the first non-trivial token after a PIPE, or the first non-trivial token after an
 * LBRACKET (a subsearch always starts a fresh pipeline with its own command name). An RBRACKET
 * does *not* reset the slot: what follows a closing subsearch bracket is more arguments to the
 * outer command, not a new one. WHITESPACE/NEWLINE/COMMENT don't consume the slot either (an
 * inline comment before a command name shouldn't hide the command). A MACRO does consume it —
 * rare in practice, and the parser (step 2) will do this properly with real argument structure;
 * this lexer-only heuristic accepts that edge case.
 */
export function computeCommandPositions(tokens: readonly Token[]): boolean[] {
  const positions = new Array<boolean>(tokens.length).fill(false);
  let expectingCommand = true;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.type === 'WHITESPACE' || token.type === 'NEWLINE' || token.type === 'COMMENT') {
      continue;
    }
    if (expectingCommand) {
      positions[i] = true;
      expectingCommand = false;
    }
    if (token.type === 'PIPE' || token.type === 'LBRACKET') {
      expectingCommand = true;
    }
  }
  return positions;
}

/** Maps one token to a space-separated CSS class string (possibly empty). Pure, no CM6 types. */
export function classNameForToken(token: Token, ctx: ClassifyContext): string {
  if (token.type === 'WORD' && ctx.isCommandPosition) {
    if (isCommand(token.value)) {
      const command = getCommand(token.value)!;
      const classes = [`cm-tok-command-${command.category}`];
      if (command.deprecated) classes.push('cm-tok-command-deprecated');
      return classes.join(' ');
    }
    return 'cm-tok-command-unknown';
  }
  switch (token.type) {
    case 'PIPE':
      return 'cm-tok-pipe';
    case 'LBRACKET':
    case 'RBRACKET':
    case 'LPAREN':
    case 'RPAREN':
    case 'COMMA':
      return 'cm-tok-punct';
    case 'STRING':
      return 'cm-tok-string';
    case 'QUOTED_FIELD':
      return 'cm-tok-field';
    case 'MACRO':
      return 'cm-tok-macro';
    case 'COMMENT':
      return 'cm-tok-comment';
    case 'TOKEN_PLACEHOLDER':
      return 'cm-tok-placeholder';
    case 'TIME_MODIFIER':
      return 'cm-tok-time';
    case 'OPERATOR':
      return 'cm-tok-operator';
    case 'BOOLEAN':
      return 'cm-tok-boolean';
    case 'KEYWORD':
      return 'cm-tok-keyword';
    case 'NUMBER':
      return 'cm-tok-number';
    case 'WORD':
      return 'cm-tok-word';
    case 'UNKNOWN':
      return 'cm-tok-unknown';
    case 'WHITESPACE':
    case 'NEWLINE':
      return '';
  }
}

/**
 * Exported only so a test can prove the fallback below: core guarantees tokens are always
 * contiguous and non-overlapping (lexer.test.ts's fast-check round-trip property), so
 * `RangeSetBuilder.add` should never actually throw here — but if a future core regression ever
 * broke that guarantee, this must degrade to no highlighting rather than crash the editor,
 * matching core's own "never throws" ethos at the UI boundary.
 */
export function buildDecorations(doc: string): DecorationSet {
  try {
    const tokens = tokenize(doc);
    const positions = computeCommandPositions(tokens);
    const builder = new RangeSetBuilder<Decoration>();
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.end <= token.start) continue;
      const className = classNameForToken(token, { isCommandPosition: positions[i]! });
      if (className) {
        builder.add(token.start, token.end, Decoration.mark({ class: className }));
      }
    }
    return builder.finish();
  } catch (err) {
    // TODO(playbook 4.6): once the "Copy diagnostics" error boundary exists, route this there
    // too. Never log doc/token text here — only the error — per CLAUDE.md's no-query-text rule.
    console.error('[makepretty] highlighting failed', err);
    return Decoration.none;
  }
}

// A StateField recomputes synchronously as part of the same transaction that changed the doc —
// simpler and easier to reason about than an async/debounced ViewPlugin, and tokenize() is proven
// O(n) (lexer.perf.test.ts: ~1 MB well under the editor's own 1 MB input limit), so recomputing
// only on doc changes (never on selection-only updates) is "only what's needed" for the sizes this
// tool actually sees — a single pasted search query, not a continuously-typed huge document.
const highlightField = StateField.define<DecorationSet>({
  create(state) {
    return buildDecorations(state.doc.toString());
  },
  update(decorations, tr) {
    return tr.docChanged ? buildDecorations(tr.state.doc.toString()) : decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function splHighlight(): Extension {
  return [highlightField];
}
