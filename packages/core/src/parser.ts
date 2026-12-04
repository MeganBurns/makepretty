import { isCommand } from './commands.js';
import type { Token } from './lexer.js';

export type Pipeline = readonly Command[];

export interface Command {
  readonly isFirst: boolean;
  readonly leading: readonly Token[];
  readonly pipe: Token | null;
  readonly beforeName: readonly Token[];
  readonly name: string;
  readonly nameToken: Token | null;
  readonly args: readonly Node[];
}

export type Node = Token | Subsearch | FuncCall | Group;

export interface Subsearch {
  readonly kind: 'subsearch';
  readonly open: Token;
  readonly pipeline: Pipeline;
  readonly close: Token | null;
}

export interface FuncCall {
  readonly kind: 'call';
  readonly name: Token;
  readonly open: Token;
  readonly args: readonly (readonly Node[])[];
  readonly commas: readonly Token[];
  readonly close: Token | null;
}

export interface Group {
  readonly kind: 'group';
  readonly open: Token;
  readonly children: readonly Node[];
  readonly close: Token | null;
}

export type DiagnosticCode =
  | 'unclosed-bracket'
  | 'unclosed-paren'
  | 'unexpected-rbracket'
  | 'unexpected-rparen'
  | 'missing-command-name'
  | 'depth-limit'
  | 'too-many-diagnostics';

/** Every code the parser reports per problem; `too-many-diagnostics` is only the summary entry. */
export type ReportedCode = Exclude<DiagnosticCode, 'too-many-diagnostics'>;

export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly start: number;
  readonly end: number;
}

export interface ParseResult {
  readonly pipeline: Pipeline;
  readonly diagnostics: readonly Diagnostic[];
  /** How many problems of each kind were past the MAX_DIAGNOSTICS cap (all 0 if none were). */
  readonly omitted: Readonly<Record<ReportedCode, number>>;
}

export const MAX_DEPTH = 50;
export const MAX_DIAGNOSTICS = 100;

export function isToken(node: Node): node is Token {
  return !('kind' in node);
}

const MESSAGES: Readonly<Record<ReportedCode, string>> = {
  'unclosed-bracket': 'This "[" has no matching "]".',
  'unclosed-paren': 'This "(" has no matching ")".',
  'unexpected-rbracket': 'This "]" has no matching "[".',
  'unexpected-rparen': 'This ")" has no matching "(".',
  'missing-command-name': 'A command name is missing after this "|".',
  'depth-limit': `Nesting deeper than ${MAX_DEPTH} levels is not parsed further.`,
};

/** The final entry's message. Only numbers go in: never query text (docs/adr/0008-parser-tree.md). */
function tooManyMessage(omitted: number): string {
  const what = omitted === 1 ? 'problem' : 'problems';
  return `...and ${omitted} more ${what} (only the first ${MAX_DIAGNOSTICS} are listed).`;
}

// Internal, mutable versions of the public (readonly) tree types. Containers are inserted into
// their parent when opened and completed when closed, so the tree is built in one forward pass.
interface MCommand {
  isFirst: boolean;
  leading: Token[];
  pipe: Token | null;
  beforeName: Token[];
  name: string;
  nameToken: Token | null;
  args: Node[];
}
interface MSubsearch {
  kind: 'subsearch';
  open: Token;
  pipeline: Command[];
  close: Token | null;
}
interface MFuncCall {
  kind: 'call';
  name: Token;
  open: Token;
  args: Node[][];
  commas: Token[];
  close: Token | null;
}
interface MGroup {
  kind: 'group';
  open: Token;
  children: Node[];
  close: Token | null;
}

interface PipelineFrame {
  readonly kind: 'pipeline';
  readonly commands: MCommand[];
  readonly subsearch: MSubsearch | null; // null for the root pipeline
  cur: MCommand | null;
  needName: boolean; // `cur` started with a pipe and has no name yet
  pending: Token[]; // trivia not yet placed (see the trivia rule in docs/adr/0008-parser-tree.md)
}
interface ParenFrame {
  readonly kind: 'paren';
  readonly node: MFuncCall | MGroup;
  segment: Node[];
}
type Frame = PipelineFrame | ParenFrame;

function isTrivia(t: Token): boolean {
  return t.type === 'WHITESPACE' || t.type === 'NEWLINE' || t.type === 'COMMENT';
}

/**
 * Builds the Pipeline tree from `tokenize()` output (CLAUDE.md §5, docs/adr/0008-parser-tree.md).
 * Never throws, runs in O(n) with an explicit frame stack (no recursion), nests containers at most
 * MAX_DEPTH deep, and is lossless: `flatten(parse(tokens).pipeline)` deep-equals `tokens`.
 */
export function parse(tokens: readonly Token[]): ParseResult {
  const diagnostics: Diagnostic[] = [];
  // Past the cap, only count: a pathological input (a 1 MB run of ")") must not allocate an
  // object per problem. The first omitted token's span anchors the final summary entry.
  let omitted = 0;
  let omittedStart = 0;
  let omittedEnd = 0;
  // One fixed object of counts, so format() can tell whether an omitted problem would block it.
  const omittedByCode: Record<ReportedCode, number> = {
    'unclosed-bracket': 0,
    'unclosed-paren': 0,
    'unexpected-rbracket': 0,
    'unexpected-rparen': 0,
    'missing-command-name': 0,
    'depth-limit': 0,
  };
  const report = (code: ReportedCode, at: Token): void => {
    if (diagnostics.length < MAX_DIAGNOSTICS) {
      diagnostics.push({ code, message: MESSAGES[code], start: at.start, end: at.end });
    } else {
      if (omitted === 0) {
        omittedStart = at.start;
        omittedEnd = at.end;
      }
      omitted++;
      omittedByCode[code]++;
    }
  };

  const root: PipelineFrame = newPipelineFrame(null);
  const stack: Frame[] = [root];
  let openSubsearches = 0;
  let overflow = 0; // unparsed openers inside the depth-limit region

  const top = (): Frame => stack[stack.length - 1] ?? root;

  /** Index of the next non-trivia token after `i`, or -1. */
  const nextSignificant = (i: number): number => {
    for (let j = i + 1; j < tokens.length; j++) {
      const t = tokens[j];
      if (t !== undefined && !isTrivia(t)) return j;
    }
    return -1;
  };

  /** Places a significant node (token or freshly opened container) into the current target. */
  const addSignificant = (node: Node, index: number): void => {
    const frame = top();
    if (frame.kind === 'paren') {
      frame.segment.push(node);
      return;
    }
    if (frame.cur === null) {
      // First command of this pipeline, with no leading pipe. Dictionary rule: a known command
      // name not followed by `=` names the command; anything else is an implicit `search`.
      const cmd = newCommand(true, frame.pending, null);
      frame.pending = [];
      frame.cur = cmd;
      frame.commands.push(cmd);
      if (
        isToken(node) &&
        (node.type === 'WORD' || node.type === 'KEYWORD') &&
        isCommand(node.value)
      ) {
        const next = tokens[nextSignificant(index)];
        if (next === undefined || next.type !== 'OPERATOR' || next.value !== '=') {
          cmd.name = node.value;
          cmd.nameToken = node;
          return;
        }
      }
      cmd.name = 'search';
      cmd.args.push(node);
      return;
    }
    const cmd = frame.cur;
    if (frame.needName) {
      frame.needName = false;
      cmd.beforeName = frame.pending;
      frame.pending = [];
      if (
        isToken(node) &&
        (node.type === 'WORD' || node.type === 'KEYWORD' || node.type === 'MACRO')
      ) {
        cmd.name = node.value;
        cmd.nameToken = node;
        return;
      }
      if (cmd.pipe) report('missing-command-name', cmd.pipe);
      cmd.args.push(node);
      return;
    }
    for (const t of frame.pending) cmd.args.push(t);
    frame.pending = [];
    cmd.args.push(node);
  };

  const addTrivia = (t: Token): void => {
    const frame = top();
    if (frame.kind === 'paren') frame.segment.push(t);
    else frame.pending.push(t);
  };

  /** Completes a pipeline frame at `]` or end of input. */
  const finishPipeline = (frame: PipelineFrame): void => {
    const cmd = frame.cur;
    if (cmd === null) {
      if (frame.pending.length > 0) {
        const implicit = newCommand(true, frame.pending, null);
        implicit.name = 'search';
        frame.commands.push(implicit);
      }
    } else {
      if (frame.needName && cmd.pipe) report('missing-command-name', cmd.pipe);
      for (const t of frame.pending) cmd.args.push(t);
    }
    frame.pending = [];
    frame.needName = false;
  };

  /** Pops paren frames down to the nearest pipeline frame, each one unclosed. */
  const closeOpenParens = (): PipelineFrame => {
    for (;;) {
      const frame = top();
      if (frame.kind === 'pipeline') return frame;
      stack.pop();
      report('unclosed-paren', frame.node.open);
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === undefined) continue;

    if (isTrivia(t)) {
      addTrivia(t);
      continue;
    }

    if (overflow > 0) {
      // Depth-limit region: everything is a plain token until the openers balance out.
      if (t.type === 'LBRACKET' || t.type === 'LPAREN') overflow += 1;
      else if (t.type === 'RBRACKET' || t.type === 'RPAREN') overflow -= 1;
      addSignificant(t, i);
      continue;
    }

    switch (t.type) {
      case 'PIPE': {
        const frame = closeOpenParens();
        if (frame.cur === null) {
          frame.cur = newCommand(true, frame.pending, t);
        } else {
          if (frame.needName && frame.cur.pipe) report('missing-command-name', frame.cur.pipe);
          frame.cur = newCommand(false, frame.pending, t);
        }
        frame.commands.push(frame.cur);
        frame.pending = [];
        frame.needName = true;
        break;
      }

      case 'LBRACKET':
      case 'LPAREN': {
        if (stack.length > MAX_DEPTH) {
          report('depth-limit', t);
          overflow = 1;
          addSignificant(t, i);
          break;
        }
        if (t.type === 'LBRACKET') {
          const node: MSubsearch = { kind: 'subsearch', open: t, pipeline: [], close: null };
          addSignificant(node, i);
          stack.push(newPipelineFrame(node));
          openSubsearches += 1;
          break;
        }
        const frame = top();
        const target = frame.kind === 'paren' ? frame.segment : frame.cur?.args;
        const prev = target?.[target.length - 1];
        // A call only when the name directly touches "(" and was already placed as an arg
        // (with pending trivia in between, positions could not be adjacent anyway).
        const isCallName =
          prev !== undefined &&
          isToken(prev) &&
          prev.type === 'WORD' &&
          prev.end === t.start &&
          (frame.kind === 'paren' || (!frame.needName && frame.pending.length === 0));
        if (isCallName && target !== undefined) {
          target.pop();
          const call: MFuncCall = {
            kind: 'call',
            name: prev,
            open: t,
            args: [],
            commas: [],
            close: null,
          };
          target.push(call);
          const segment: Node[] = [];
          call.args.push(segment);
          stack.push({ kind: 'paren', node: call, segment });
        } else {
          const group: MGroup = { kind: 'group', open: t, children: [], close: null };
          addSignificant(group, i);
          stack.push({ kind: 'paren', node: group, segment: group.children });
        }
        break;
      }

      case 'RPAREN': {
        const frame = top();
        if (frame.kind === 'paren') {
          frame.node.close = t;
          stack.pop();
        } else {
          report('unexpected-rparen', t);
          addSignificant(t, i);
        }
        break;
      }

      case 'RBRACKET': {
        if (openSubsearches === 0) {
          report('unexpected-rbracket', t);
          addSignificant(t, i);
          break;
        }
        const frame = closeOpenParens();
        finishPipeline(frame);
        stack.pop();
        openSubsearches -= 1;
        if (frame.subsearch) {
          frame.subsearch.pipeline = frame.commands;
          frame.subsearch.close = t;
        }
        break;
      }

      case 'COMMA': {
        const frame = top();
        if (frame.kind === 'paren' && frame.node.kind === 'call') {
          frame.node.commas.push(t);
          frame.segment = [];
          frame.node.args.push(frame.segment);
        } else {
          addSignificant(t, i);
        }
        break;
      }

      default:
        addSignificant(t, i);
    }
  }

  // End of input: close everything still open, innermost first.
  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame === undefined) break;
    if (frame.kind === 'paren') {
      report('unclosed-paren', frame.node.open);
      continue;
    }
    finishPipeline(frame);
    if (frame.subsearch) {
      frame.subsearch.pipeline = frame.commands;
      report('unclosed-bracket', frame.subsearch.open);
    }
  }

  diagnostics.sort((a, b) => a.start - b.start);
  if (omitted > 0) {
    diagnostics.push({
      code: 'too-many-diagnostics',
      message: tooManyMessage(omitted),
      start: omittedStart,
      end: omittedEnd,
    });
  }
  return { pipeline: root.commands, diagnostics, omitted: omittedByCode };
}

function newPipelineFrame(subsearch: MSubsearch | null): PipelineFrame {
  return { kind: 'pipeline', commands: [], subsearch, cur: null, needName: false, pending: [] };
}

function newCommand(isFirst: boolean, leading: Token[], pipe: Token | null): MCommand {
  return { isFirst, leading, pipe, beforeName: [], name: '', nameToken: null, args: [] };
}

/**
 * The inverse of parse(): every token of the tree, in source order. Recursion here is bounded by
 * MAX_DEPTH, which parse() enforces.
 */
export function flatten(pipeline: Pipeline): Token[] {
  const out: Token[] = [];
  flattenPipeline(pipeline, out);
  return out;
}

function flattenPipeline(pipeline: Pipeline, out: Token[]): void {
  for (const cmd of pipeline) {
    // A loop, not push(...spread): a trivia run can hold a million tokens (1 MB of newlines),
    // and spreading that many arguments throws a RangeError.
    for (const t of cmd.leading) out.push(t);
    if (cmd.pipe) out.push(cmd.pipe);
    for (const t of cmd.beforeName) out.push(t);
    if (cmd.nameToken) out.push(cmd.nameToken);
    flattenNodes(cmd.args, out);
  }
}

function flattenNodes(nodes: readonly Node[], out: Token[]): void {
  for (const node of nodes) {
    if (isToken(node)) {
      out.push(node);
      continue;
    }
    switch (node.kind) {
      case 'subsearch':
        out.push(node.open);
        flattenPipeline(node.pipeline, out);
        break;
      case 'call':
        out.push(node.name, node.open);
        node.args.forEach((segment, i) => {
          flattenNodes(segment, out);
          const comma = node.commas[i];
          if (comma) out.push(comma);
        });
        break;
      case 'group':
        out.push(node.open);
        flattenNodes(node.children, out);
        break;
    }
    if (node.close) out.push(node.close);
  }
}
