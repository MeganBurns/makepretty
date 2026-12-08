// "Redact before sharing" (CLAUDE.md §6 Privacy): swaps IP addresses and long quoted literals for
// placeholders so a share link carries less of the original search. Opt-in, and the share popover
// shows every change. Pure text scan: no regex, linear time, never throws on any string.
//
// Placeholders keep the search's shape: IPv4 → 192.0.2.N / 198.51.100.N / 203.0.113.N (RFC 5737
// documentation ranges), IPv6 → 2001:db8::N (RFC 3849), long literals → "REDACTED_N". The same
// original always gets the same placeholder, numbered in order of first appearance, and a
// placeholder never reuses a value that is already in the search. Addresses that are already in
// a documentation range are left alone (they are placeholders already). Strings in `rex` and
// `regex` commands are kept: people usually share those to get help with the pattern.
import { tokenize } from '@makepretty/core';

/** Quoted literals with at least this many characters between the quotes are redacted. */
export const LONG_LITERAL_CHARS = 20;

export type RedactionKind = 'ipv4' | 'ipv6' | 'literal';

export interface Redaction {
  readonly kind: RedactionKind;
  readonly original: string;
  readonly replacement: string;
  /** How many times this original appears. */
  readonly count: number;
}

export interface RedactResult {
  readonly text: string;
  /** One entry per distinct original, in order of first appearance. */
  readonly changes: readonly Redaction[];
}

interface Span {
  readonly start: number;
  readonly end: number;
  readonly kind: RedactionKind;
}

const isDigit = (c: number): boolean => c >= 0x30 && c <= 0x39;
const isHex = (c: number): boolean =>
  isDigit(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);
const isWordChar = (c: number): boolean =>
  isDigit(c) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f;

const DOT = 0x2e;
const COLON = 0x3a;

/**
 * Length of a dotted-quad IPv4 address starting exactly at `i` (0–255 per octet, 1–3 digits), or 0.
 * Doesn't check the boundaries.
 */
function ipv4Length(text: string, i: number): number {
  let p = i;
  for (let octet = 0; octet < 4; octet++) {
    if (octet > 0) {
      if (text.charCodeAt(p) !== DOT) return 0;
      p++;
    }
    let digits = 0;
    let value = 0;
    while (digits < 4 && isDigit(text.charCodeAt(p))) {
      value = value * 10 + (text.charCodeAt(p) - 0x30);
      digits++;
      p++;
    }
    if (digits === 0 || digits > 3 || value > 255) return 0;
  }
  return p - i;
}

/** Whether `s` (a run of hex digits, colons and dots) is a whole IPv6 address. */
function isIpv6(s: string): boolean {
  const halves = s.split('::');
  if (halves.length > 2) return false;
  const compressed = halves.length === 2;
  const groups: string[] = [];
  for (const half of halves) if (half !== '') groups.push(...half.split(':'));
  if (groups.length === 0) return false; // a bare "::"
  let count = 0;
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g]!;
    if (group.includes('.')) {
      // Only the last group may be an embedded IPv4 address (e.g. ::ffff:192.0.2.1).
      if (g !== groups.length - 1 || ipv4Length(group, 0) !== group.length) return false;
      count += 2;
    } else {
      if (group.length < 1 || group.length > 4) return false;
      count += 1;
    }
  }
  return compressed ? count <= 7 : count === 8;
}

function isDocumentationIpv4(ip: string): boolean {
  return ip.startsWith('192.0.2.') || ip.startsWith('198.51.100.') || ip.startsWith('203.0.113.');
}

function isDocumentationIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  return lower.startsWith('2001:db8:') || lower.startsWith('2001:0db8:');
}

/** IP address spans outside `skip` (sorted, non-overlapping literal spans). */
function findIps(text: string, skip: readonly Span[]): Span[] {
  const spans: Span[] = [];
  let s = 0;
  let i = 0;
  while (i < text.length) {
    // Jump over a redacted literal.
    const literal = skip[s];
    if (literal && i >= literal.start) {
      if (i < literal.end) i = literal.end;
      s++;
      continue;
    }
    const c = text.charCodeAt(i);
    const prev = i > 0 ? text.charCodeAt(i - 1) : -1;
    if (!(isHex(c) || c === COLON) || isWordChar(prev) || prev === DOT || prev === COLON) {
      i++;
      continue;
    }
    // The longest run that could be an address: hex digits, colons and dots.
    let end = i;
    let colons = 0;
    while (end < text.length) {
      const ch = text.charCodeAt(end);
      if (ch === COLON) colons++;
      else if (!(isHex(ch) || ch === DOT)) break;
      end++;
    }
    // A literal starts with a quote, which a run can't contain, so `end` never reaches into one.
    const limit = end;
    if (colons >= 2) {
      const run = text.slice(i, limit);
      if (!isWordChar(text.charCodeAt(limit)) && isIpv6(run)) {
        spans.push({ start: i, end: limit, kind: 'ipv6' });
        i = limit;
        continue;
      }
    }
    if (isDigit(c)) {
      const len = ipv4Length(text, i);
      const after = i + len;
      const next = text.charCodeAt(after);
      const dotDigit = next === DOT && isDigit(text.charCodeAt(after + 1));
      if (len > 0 && after <= limit && !isWordChar(next) && !dotDigit) {
        spans.push({ start: i, end: after, kind: 'ipv4' });
        i = after;
        continue;
      }
    }
    // Not an address: skip the whole run, so nothing inside it starts a match (keeps this linear).
    i = Math.max(i + 1, limit);
  }
  return spans;
}

interface LiteralScan {
  readonly spans: Span[];
  /** Placeholder numbers already used by literals in the text, e.g. "REDACTED_3" → 3. */
  readonly taken: Set<number>;
}

/** Closed double-quoted strings with long content, except those in rex/regex commands. */
function findLongLiterals(text: string): LiteralScan {
  const spans: Span[] = [];
  const taken = new Set<number>();
  const stack: string[] = [];
  let command = '';
  let expectName = true;
  for (const token of tokenize(text)) {
    switch (token.type) {
      case 'WHITESPACE':
      case 'NEWLINE':
      case 'COMMENT':
        continue;
      case 'PIPE':
        expectName = true;
        continue;
      case 'LBRACKET':
        stack.push(command);
        expectName = true;
        continue;
      case 'RBRACKET':
        command = stack.pop() ?? '';
        expectName = false;
        continue;
      default:
        break;
    }
    if (expectName) {
      expectName = false;
      if (token.type === 'WORD') {
        command = token.value.toLowerCase();
        continue;
      }
      command = ''; // e.g. a search that starts with a quoted term
    }
    if (token.type !== 'STRING') continue;
    const content = closedStringContent(token.value);
    if (content === undefined) continue;
    const n = placeholderNumber(content);
    if (n !== undefined) taken.add(n);
    if (content.length < LONG_LITERAL_CHARS || command === 'rex' || command === 'regex') continue;
    spans.push({ start: token.start, end: token.end, kind: 'literal' });
  }
  return { spans, taken };
}

/** The text between the quotes of a closed "…" string, or undefined if it never closes. */
function closedStringContent(value: string): string | undefined {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) return undefined;
  let backslashes = 0;
  for (let j = value.length - 2; j > 0 && value.charCodeAt(j) === 0x5c; j--) backslashes++;
  return backslashes % 2 === 0 ? value.slice(1, -1) : undefined;
}

function placeholderNumber(content: string): number | undefined {
  if (!content.startsWith('REDACTED_')) return undefined;
  const digits = content.slice('REDACTED_'.length);
  if (digits === '' || digits.length > 9) return undefined;
  for (let j = 0; j < digits.length; j++) if (!isDigit(digits.charCodeAt(j))) return undefined;
  return Number(digits);
}

const IPV4_RANGES = ['192.0.2.', '198.51.100.', '203.0.113.'];

/** Hands out placeholders in order, skipping any that are already in the text. */
function placeholderSource(kind: RedactionKind, taken: ReadonlySet<string>): () => string {
  let n = 0;
  return () => {
    for (;;) {
      n++;
      let candidate: string;
      if (kind === 'ipv4') {
        const range = IPV4_RANGES[Math.floor((n - 1) / 254)];
        candidate = range ? `${range}${((n - 1) % 254) + 1}` : `REDACTED_IP_${n}`;
      } else if (kind === 'ipv6') {
        candidate = `2001:db8::${n.toString(16)}`;
      } else {
        candidate = `"REDACTED_${n}"`;
      }
      if (!taken.has(candidate)) return candidate;
    }
  };
}

export function redact(text: string): RedactResult {
  const literals = findLongLiterals(text);
  const ips = findIps(text, literals.spans);
  const spans = [...literals.spans, ...ips].sort((a, b) => a.start - b.start);

  // Values already in the text that a placeholder must not collide with.
  const taken = new Set<string>();
  for (const n of literals.taken) taken.add(`"REDACTED_${n}"`);
  for (const span of ips) {
    const value = text.slice(span.start, span.end);
    taken.add(span.kind === 'ipv6' ? value.toLowerCase() : value);
  }

  const next: Record<RedactionKind, () => string> = {
    ipv4: placeholderSource('ipv4', taken),
    ipv6: placeholderSource('ipv6', taken),
    literal: placeholderSource('literal', taken),
  };
  const byOriginal = new Map<
    string,
    { kind: RedactionKind; original: string; replacement: string; count: number }
  >();
  const out: string[] = [];
  let last = 0;
  for (const span of spans) {
    const original = text.slice(span.start, span.end);
    if (
      (span.kind === 'ipv4' && isDocumentationIpv4(original)) ||
      (span.kind === 'ipv6' && isDocumentationIpv6(original))
    ) {
      continue;
    }
    const key = `${span.kind}\u0000${span.kind === 'ipv6' ? original.toLowerCase() : original}`;
    let entry = byOriginal.get(key);
    if (!entry) {
      entry = { kind: span.kind, original, replacement: next[span.kind](), count: 0 };
      byOriginal.set(key, entry);
    }
    entry.count++;
    out.push(text.slice(last, span.start), entry.replacement);
    last = span.end;
  }
  out.push(text.slice(last));

  return { text: out.join(''), changes: [...byOriginal.values()] };
}
