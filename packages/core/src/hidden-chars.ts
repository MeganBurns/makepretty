/**
 * Detects the "Trojan Source" style hidden and look-alike characters called out in
 * CLAUDE.md §6: bidi overrides, zero-width characters, non-breaking spaces, smart quotes,
 * and full-width look-alikes of SPL's own pipe/bracket characters. Pure text scan, no regex
 * (so no ReDoS risk), linear in input length. The lexer swallows these unchanged inside an
 * already-open string/macro/comment, so this scans the raw text independently of tokenize() —
 * the characters are a security signal regardless of lexical context.
 */

export interface HiddenCharMatch {
  readonly start: number;
  readonly end: number;
  readonly char: string;
  readonly codePoint: number;
  readonly label: string;
}

function labelFor(codePoint: number): string | undefined {
  switch (codePoint) {
    case 0x202a:
      return 'Left-to-right embedding (bidi direction override)';
    case 0x202b:
      return 'Right-to-left embedding (bidi direction override)';
    case 0x202c:
      return 'Pop directional formatting (bidi direction override)';
    case 0x202d:
      return 'Left-to-right override (bidi direction override)';
    case 0x202e:
      return 'Right-to-left override (bidi direction override)';
    case 0x2066:
      return 'Left-to-right isolate (bidi direction override)';
    case 0x2067:
      return 'Right-to-left isolate (bidi direction override)';
    case 0x2068:
      return 'First-strong isolate (bidi direction override)';
    case 0x2069:
      return 'Pop directional isolate (bidi direction override)';
    case 0x200b:
      return 'Zero-width space';
    case 0x200c:
      return 'Zero-width non-joiner';
    case 0x200d:
      return 'Zero-width joiner';
    case 0xfeff:
      return 'Zero-width no-break space (byte order mark)';
    case 0x00a0:
      return 'Non-breaking space';
    case 0x201c:
      return 'Left double smart quote (“)';
    case 0x201d:
      return 'Right double smart quote (”)';
    case 0x2018:
      return 'Left single smart quote (‘)';
    case 0x2019:
      return 'Right single smart quote (’)';
    case 0xff5c:
      return 'Full-width vertical line (looks like a pipe)';
    case 0xff3b:
      return 'Full-width left square bracket (looks like [)';
    case 0xff3d:
      return 'Full-width right square bracket (looks like ])';
    default:
      return undefined;
  }
}

export function findHiddenChars(input: string): HiddenCharMatch[] {
  const matches: HiddenCharMatch[] = [];
  for (let i = 0; i < input.length;) {
    // Always defined: i < input.length guarantees a code point starts at i.
    const codePoint = input.codePointAt(i)!;
    const char = String.fromCodePoint(codePoint);
    const label = labelFor(codePoint);
    if (label !== undefined) {
      matches.push({ start: i, end: i + char.length, char, codePoint, label });
    }
    i += char.length;
  }
  return matches;
}
