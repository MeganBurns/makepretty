import { isCommandKeyword, type Token } from './lexer.js';
import {
  flatten,
  isToken,
  type Command,
  type FuncCall,
  type Group,
  type Node,
  type Pipeline,
  type Subsearch,
} from './parser.js';
import { isStructural, type KeywordCase } from './verify.js';

export type IndentOption = 2 | 4 | 'tab';
export type PipePosition = 'lineStart' | 'lineEnd';

/** The printer options (CLAUDE.md §5, kept to five). Layout rules: docs/style-guide.md. */
export interface FormatOptions {
  readonly indent: IndentOption;
  readonly pipePosition: PipePosition;
  readonly keywordCase: KeywordCase;
  readonly breakLongLists: boolean;
  readonly printWidth: number;
}

export const DEFAULT_FORMAT_OPTIONS: Readonly<FormatOptions> = Object.freeze({
  indent: 4,
  pipePosition: 'lineStart',
  keywordCase: 'preserve',
  breakLongLists: true,
  printWidth: 100,
});

// Commands whose comma lists (and the calls inside them) may be broken by breakLongLists.
const EVAL_FAMILY = new Set(['eval', 'fieldformat']);
const STATS_FAMILY = new Set([
  'stats',
  'eventstats',
  'streamstats',
  'tstats',
  'chart',
  'timechart',
]);
// Commands where a by/as/over/where may be a search term or a field name: never re-cased, and never
// broken before as a clause.
const NO_RECASE = new Set(['search', 'where', 'eval', 'fieldformat']);
// Clause keywords a long command breaks before (any command outside NO_RECASE).
const CLAUSE_KEYWORDS = new Set(['by', 'over', 'where']);
// Commands with a `from datamodel=…` clause. `from` is a plain WORD (ADR 0005), so it's matched here
// by value, and only in these commands.
const FROM_CLAUSE = new Set(['tstats']);

/** Columns a tab counts for when measuring line width. */
const TAB_WIDTH = 4;

// Per significant token, indexed by token.start: facts about the boundary *before* it in the input.
const GAP = 1; // whitespace was there
const SEP = 2; // the boundary counts one column in the flat (single-line) rendering
const FORCED = 4; // a newline next to a comment at a non-structural boundary: kept as a line break

const SPACE = { kind: 'space' } as const;
const TIGHT = { kind: 'tight' } as const;

type Pending =
  | { readonly kind: 'break'; readonly level: number } // structural boundaries only
  | { readonly kind: 'space' } // structural boundaries only
  | { readonly kind: 'tight' } // structural boundaries only
  | { readonly kind: 'breakIfGap'; readonly level: number }; // any boundary: breaks an existing gap

interface Measure {
  /** No significant token at all (a whitespace-only command). */
  readonly empty: boolean;
  /** Sum of (token width + flat boundary width) over every significant token in the node. */
  readonly sum: number;
  /** Width of the boundary before the node's first token, to subtract for the node's own width. */
  readonly lead: number;
  /** The boundary before the node's first token is FORCED (it is inside any enclosing node). */
  readonly leadForced: boolean;
  /** A FORCED boundary inside the node (not counting the one before its first token). */
  readonly forced: boolean;
  /** Must be printed as a block: several commands, a forced break, or a nested block inside. */
  readonly block: boolean;
}

interface Ctx {
  readonly cmdLevel: number;
  readonly forceLevel: number;
  readonly flat: boolean;
  readonly breakCalls: boolean;
}

/**
 * Prints a Pipeline tree as formatted SPL (CLAUDE.md §5, docs/style-guide.md). Only picks a kind
 * for each gap between tokens (none, one space, or a line break plus indent); gaps are added or
 * removed only at the structural boundaries verify() allows, and tokens are never reordered or
 * changed except for keyword case. Recursion is bounded by MAX_DEPTH, which parse() enforces.
 *
 * Idempotence: every decision depends only on tokens, gap presence, FORCED boundaries and flat
 * widths, all of which a second pass sees unchanged (docs/adr/0010-formatter-safety.md).
 */
export function print(pipeline: Pipeline, options: FormatOptions): string {
  return new Printer(pipeline, options).run();
}

class Printer {
  private readonly opts: FormatOptions;
  private readonly unit: string;
  private readonly unitWidth: number;
  private readonly pipeline: Pipeline;
  private flags: Uint8Array = new Uint8Array(0);
  private readonly measures = new Map<object, Measure>();
  private readonly indents: string[] = [];

  private readonly parts: string[] = [];
  private col = 0;
  private lineLevel = 0;
  private prev: Token | null = null;
  private pending: Pending | null = null;
  private startLevel: number | null = null;

  constructor(pipeline: Pipeline, options: FormatOptions) {
    this.pipeline = pipeline;
    this.opts = options;
    this.unit = options.indent === 'tab' ? '\t' : ' '.repeat(options.indent);
    this.unitWidth = options.indent === 'tab' ? TAB_WIDTH : options.indent;
  }

  run(): string {
    this.computeFlags();
    this.printPipeline(this.pipeline, 0, false);
    return this.parts.join('');
  }

  // ---- Input facts

  private computeFlags(): void {
    const all = flatten(this.pipeline);
    const last = all[all.length - 1];
    this.flags = new Uint8Array(last === undefined ? 0 : last.start + 1);
    let prevSig: Token | null = null;
    let gap = false;
    let newline = false;
    for (const t of all) {
      if (t.type === 'WHITESPACE') {
        gap = true;
        continue;
      }
      if (t.type === 'NEWLINE') {
        gap = true;
        newline = true;
        continue;
      }
      let f = gap ? GAP : 0;
      if (prevSig !== null) {
        const structural = isStructural(prevSig.type, t.type);
        let sep: boolean;
        if (!structural) sep = gap;
        else sep = prevSig.type !== 'LBRACKET' && t.type !== 'RBRACKET'; // around a pipe: one space
        if (sep) f |= SEP;
        if (newline && !structural && (isCommentLike(prevSig) || isCommentLike(t))) {
          f |= FORCED;
        }
      }
      this.flags[t.start] = f;
      prevSig = t;
      gap = false;
      newline = false;
    }
  }

  private flag(t: Token, bit: number): boolean {
    return ((this.flags[t.start] ?? 0) & bit) !== 0;
  }

  // ---- Flat widths, memoized per container so the whole pass stays linear

  tokenSum(t: Token): number {
    return t.value.length + (this.flag(t, SEP) ? 1 : 0);
  }

  private measureCommand(cmd: Command): Measure {
    const cached = this.measures.get(cmd);
    if (cached) return cached;
    const acc = new Acc(this);
    if (cmd.pipe) acc.token(cmd.pipe);
    for (const t of cmd.beforeName) if (isSignificant(t)) acc.token(t);
    if (cmd.nameToken) acc.token(cmd.nameToken);
    for (const n of cmd.args) acc.node(n);
    const m = acc.done(false);
    this.measures.set(cmd, m);
    return m;
  }

  measureNode(node: Exclude<Node, Token>): Measure {
    const cached = this.measures.get(node);
    if (cached) return cached;
    const acc = new Acc(this);
    let block = false;
    switch (node.kind) {
      case 'subsearch':
        acc.token(node.open);
        for (const cmd of node.pipeline) {
          for (const t of cmd.leading) if (isSignificant(t)) acc.token(t);
          acc.merge(this.measureCommand(cmd));
        }
        if (node.close) acc.token(node.close);
        block = node.pipeline.length > 1;
        break;
      case 'call':
        acc.token(node.name);
        acc.token(node.open);
        node.args.forEach((segment, i) => {
          for (const n of segment) acc.node(n);
          const comma = node.commas[i];
          if (comma) acc.token(comma);
        });
        if (node.close) acc.token(node.close);
        break;
      case 'group':
        acc.token(node.open);
        for (const n of node.children) acc.node(n);
        if (node.close) acc.token(node.close);
        break;
    }
    const m = acc.done(block);
    this.measures.set(node, m);
    return m;
  }

  private width(m: Measure): number {
    return m.sum - m.lead;
  }

  isForced(t: Token): boolean {
    return this.flag(t, FORCED);
  }

  // ---- Output

  private request(p: Pending): void {
    this.pending = p;
  }

  private newline(level: number): void {
    let indent = this.indents[level];
    if (indent === undefined) {
      indent = '\n' + this.unit.repeat(level);
      this.indents[level] = indent;
    }
    this.parts.push(indent);
    this.col = level * this.unitWidth;
    this.lineLevel = level;
  }

  private emit(t: Token, level: number, value: string = t.value): void {
    const p = this.pending;
    this.pending = null;
    const forceLevel = this.startLevel ?? level;
    // A comment macro before the command's first real token (`comment("…")` on its own line) is an
    // arg, not leading trivia: keep the start level for the token after it.
    if (!isCommentLike(t)) this.startLevel = null;
    if (this.prev !== null) {
      const gap = this.flag(t, GAP);
      if (p !== null && p.kind === 'break') this.newline(p.level);
      else if (p !== null && p.kind === 'space') this.space();
      else if (p !== null && p.kind === 'tight') {
        // nothing
      } else if (p !== null && gap)
        this.newline(p.level); // breakIfGap
      else if (this.flag(t, FORCED)) this.newline(forceLevel);
      else if (gap) this.space();
    }
    this.parts.push(value);
    const nl = value.lastIndexOf('\n');
    this.col = nl === -1 ? this.col + value.length : value.length - nl - 1;
    this.prev = t;
  }

  private space(): void {
    this.parts.push(' ');
    this.col += 1;
  }

  // ---- Tree walk

  /** `flat`: inside an inline subsearch, which only ever holds one command and never breaks. */
  private printPipeline(pipeline: Pipeline, level: number, flat: boolean): void {
    pipeline.forEach((cmd, i) => {
      for (const t of cmd.leading) if (isSignificant(t)) this.emit(t, level);
      // A kept line break before the command's own first token (after a comment on its own line)
      // starts the command at its level, not at continuation indent.
      this.startLevel = level;
      if (cmd.pipe) {
        if (i === 0) {
          this.emit(cmd.pipe, level);
          this.request(SPACE);
        } else if (this.opts.pipePosition === 'lineEnd') {
          this.request(SPACE);
          this.emit(cmd.pipe, level);
          this.request({ kind: 'break', level });
        } else {
          this.request({ kind: 'break', level });
          this.emit(cmd.pipe, level);
          this.request(SPACE);
        }
      }
      for (const t of cmd.beforeName) if (isSignificant(t)) this.emit(t, level + 1);
      if (cmd.nameToken) this.emit(cmd.nameToken, level + 1);
      this.printArgs(cmd, level, flat);
      // A request left over (after a block's "]") never crosses into the next command.
      this.pending = null;
    });
  }

  private printArgs(cmd: Command, level: number, flat: boolean): void {
    const name = cmd.name.toLowerCase();
    const isStats = STATS_FAMILY.has(name);
    const isList = isStats || EVAL_FAMILY.has(name);
    const canBreak = this.opts.breakLongLists && !flat && isList;
    const long =
      this.opts.breakLongLists &&
      !flat &&
      level * this.unitWidth + this.width(this.measureCommand(cmd)) > this.opts.printWidth;
    const listBreak = long && isList;
    const clauseBreak = long && !NO_RECASE.has(name);
    const hasFrom = FROM_CLAUSE.has(name);
    const recase = this.opts.keywordCase !== 'preserve' && !NO_RECASE.has(name);
    const ctx: Ctx = { cmdLevel: level, forceLevel: level + 1, flat, breakCalls: canBreak };
    const sig = cmd.args.filter((n) => !isToken(n) || isSignificant(n));

    let afterComma = false;
    let inClause = false;
    sig.forEach((node, k) => {
      if (isToken(node) && isCommentLike(node)) {
        // A comment right after a comma stays on the comma's line.
        this.emit(node, ctx.forceLevel);
        return;
      }
      if (listBreak && afterComma && !inClause) {
        this.request({ kind: 'breakIfGap', level: level + 1 });
      }
      afterComma = false;
      if (!isToken(node)) {
        this.printNode(node, ctx);
        return;
      }
      const lower = node.value.toLowerCase();
      if (
        clauseBreak &&
        ((node.type === 'KEYWORD' && CLAUSE_KEYWORDS.has(lower)) ||
          (hasFrom && node.type === 'WORD' && lower === 'from')) &&
        !isOperator(sig[k - 1]) &&
        !isOperator(sig[k + 1])
      ) {
        this.request({ kind: 'breakIfGap', level: level + 1 });
        inClause = true;
      }
      afterComma = node.type === 'COMMA';
      let value = node.value;
      if (
        recase &&
        node.type === 'KEYWORD' &&
        isCommandKeyword(lower) &&
        !isOperator(sig[k - 1]) &&
        !isOperator(sig[k + 1])
      ) {
        value = this.opts.keywordCase === 'upper' ? node.value.toUpperCase() : lower;
      }
      this.emit(node, ctx.forceLevel, value);
    });
  }

  private printNode(node: Exclude<Node, Token>, ctx: Ctx): void {
    switch (node.kind) {
      case 'subsearch':
        this.printSubsearch(node, ctx);
        return;
      case 'call':
        this.printCall(node, ctx);
        return;
      case 'group':
        this.printGroup(node, ctx);
        return;
    }
  }

  private printNodes(nodes: readonly Node[], ctx: Ctx, breakFirstAt: number | null): void {
    let first = true;
    for (const node of nodes) {
      if (isToken(node)) {
        if (!isSignificant(node)) continue;
        if (isCommentLike(node)) {
          this.emit(node, ctx.forceLevel);
          continue;
        }
      }
      if (first && breakFirstAt !== null) this.request({ kind: 'breakIfGap', level: breakFirstAt });
      first = false;
      if (isToken(node)) this.emit(node, ctx.forceLevel);
      else this.printNode(node, ctx);
    }
  }

  private printCall(call: FuncCall, ctx: Ctx): void {
    this.emit(call.name, ctx.forceLevel);
    const startCol = this.col - call.name.value.length;
    this.emit(call.open, ctx.forceLevel);
    const broken =
      ctx.breakCalls &&
      !ctx.flat &&
      call.commas.length > 0 &&
      startCol + this.width(this.measureNode(call)) > this.opts.printWidth;
    const argLevel = Math.max(this.lineLevel, ctx.cmdLevel + 1) + 1;
    const inner: Ctx = broken ? { ...ctx, forceLevel: argLevel } : ctx;
    const pairs = call.name.value.toLowerCase() === 'case';
    call.args.forEach((segment, i) => {
      const breakHere = broken && i > 0 && (!pairs || i % 2 === 0);
      this.printNodes(segment, inner, breakHere ? argLevel : null);
      const comma = call.commas[i];
      if (comma) this.emit(comma, inner.forceLevel);
    });
    if (call.close) this.emit(call.close, inner.forceLevel);
  }

  private printGroup(group: Group, ctx: Ctx): void {
    this.emit(group.open, ctx.forceLevel);
    this.printNodes(group.children, ctx, null);
    if (group.close) this.emit(group.close, ctx.forceLevel);
  }

  private printSubsearch(sub: Subsearch, ctx: Ctx): void {
    const inner = ctx.cmdLevel + 1;
    const m = this.measureNode(sub);
    const gapBefore = this.flag(sub.open, GAP) ? 1 : 0;
    const inline =
      ctx.flat || (!m.block && this.col + gapBefore + this.width(m) <= this.opts.printWidth);
    if (inline) {
      this.emit(sub.open, ctx.forceLevel);
      this.request(TIGHT);
      this.printPipeline(sub.pipeline, inner, true);
      if (sub.close) {
        this.request(TIGHT);
        this.emit(sub.close, ctx.forceLevel);
      }
      return;
    }
    this.request({ kind: 'breakIfGap', level: inner });
    this.emit(sub.open, ctx.forceLevel);
    this.request(SPACE);
    this.printPipeline(sub.pipeline, inner, false);
    if (sub.close) {
      this.request(SPACE);
      this.emit(sub.close, ctx.forceLevel);
    }
    this.request({ kind: 'breakIfGap', level: ctx.cmdLevel + 1 });
  }
}

/** Accumulates a Measure over a node's tokens in source order. */
class Acc {
  private empty = true;
  private sum = 0;
  private lead = 0;
  private leadForced = false;
  private forced = false;
  private block = false;
  private readonly p: Printer;

  constructor(p: Printer) {
    this.p = p;
  }

  token(t: Token): void {
    const s = this.p.tokenSum(t);
    const forced = this.p.isForced(t);
    if (this.empty) {
      this.empty = false;
      this.lead = s - t.value.length;
      this.leadForced = forced;
    } else if (forced) {
      this.forced = true;
    }
    this.sum += s;
  }

  node(n: Node): void {
    if (isToken(n)) {
      if (isSignificant(n)) this.token(n);
      return;
    }
    this.merge(this.p.measureNode(n));
  }

  merge(m: Measure): void {
    if (m.empty) return;
    if (this.empty) {
      this.empty = false;
      this.lead = m.lead;
      this.leadForced = m.leadForced;
    } else if (m.leadForced) {
      // The child's first boundary is inside this node, so it counts here unless it's our first.
      this.forced = true;
    }
    this.sum += m.sum;
    if (m.forced) this.forced = true;
    if (m.block) this.block = true;
  }

  done(block: boolean): Measure {
    return {
      empty: this.empty,
      sum: this.sum,
      lead: this.lead,
      leadForced: this.leadForced,
      forced: this.forced,
      block: block || this.forced || this.block,
    };
  }
}

function isSignificant(t: Token): boolean {
  return t.type !== 'WHITESPACE' && t.type !== 'NEWLINE';
}

/**
 * A ``` comment, or a `comment(...)` macro (exact, case-sensitive prefix). The lexer keeps the macro a
 * MACRO (it never special-cases macros by name); only layout treats it as a comment.
 */
function isCommentLike(t: Token): boolean {
  return t.type === 'COMMENT' || (t.type === 'MACRO' && t.value.startsWith('`comment('));
}

function isOperator(n: Node | undefined): boolean {
  return n !== undefined && isToken(n) && n.type === 'OPERATOR';
}
