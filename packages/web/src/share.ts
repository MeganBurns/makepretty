// Versioned share links (CLAUDE.md §6, §9; docs/adr/0012-share-link-codec.md).
//
//   #v1:<lz-string compressToEncodedURIComponent(JSON {t: text, o?: options})>
//
// A share link is attacker-controlled input. decodeShare() caps the fragment before decompressing
// and the decompressed size while decompressing, parses JSON in a try/catch, checks the shape,
// keeps only valid options (the settings validator) and never throws. The text it returns is only
// ever put into the editor as text. Messages never quote the link.
//
// Never break an old link: every version that was ever published keeps its decoder in DECODERS,
// unchanged. A new format gets a new version (v2, …) and its own entry.
import {
  DEFAULT_FORMAT_OPTIONS,
  findHiddenChars,
  type FormatOptions,
  type HiddenCharMatch,
} from '@makepretty/core';
import { compressToURI, decompressFromURI } from './lz.js';
import { pickOptions } from './settings.js';

/** Decompressed JSON cap: 100 KB, counted in UTF-16 code units (CLAUDE.md §6 "Limits"). */
export const MAX_SHARE_JSON_CHARS = 102_400;
/**
 * Encoded cap, checked before any decompression. Room for the worst case: 100 KB of text where
 * every character is new to the compressor costs about 4 link characters each (a test pins this).
 */
export const MAX_SHARE_FRAGMENT_CHARS = 450_000;
/** Past this, some chat apps and email clients cut links short. */
export const LONG_LINK_CHARS = 8_000;

export const CURRENT_VERSION = 'v1';

export type ShareErrorCode = 'unknown-version' | 'too-long' | 'too-large' | 'corrupt' | 'empty';

export type DecodeResult =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'ok';
      readonly text: string;
      readonly options: Partial<FormatOptions>;
      readonly hiddenChars: readonly HiddenCharMatch[];
    }
  | { readonly kind: 'error'; readonly code: ShareErrorCode };

/** Fixed text for each failure. Never includes anything from the link. */
export const SHARE_ERROR_MESSAGES: Readonly<Record<ShareErrorCode, string>> = Object.freeze({
  'unknown-version':
    "This share link was made by a newer version of makepretty and can't be opened here. Reload the page to get the latest version. The page is ready to use.",
  'too-long':
    'This share link is too long to open (share links hold up to 100 KB of search). The page is ready to use.',
  'too-large':
    'This share link holds more than 100 KB of search, the most a link can carry. It was not opened. The page is ready to use.',
  corrupt:
    "This share link is damaged or incomplete, so it couldn't be opened (it may have been cut off when it was copied or pasted). The page is ready to use.",
  empty: 'This share link holds an empty search. The page is ready to use.',
});

export type EncodeResult =
  | { readonly ok: true; readonly hash: string }
  | { readonly ok: false; readonly reason: 'empty' | 'too-large' };

/**
 * Builds `#v1:…` for `text`. The options go in only when they differ from the defaults, so a
 * link made with default settings is as short as it can be.
 */
export function encodeShare(text: string, options?: FormatOptions): EncodeResult {
  if (text === '') return { ok: false, reason: 'empty' };
  const payload: { t: string; o?: Partial<FormatOptions> } = { t: text };
  if (options) {
    const o = pickOptions(options);
    const differs = (Object.keys(o) as (keyof FormatOptions)[]).some(
      (k) => o[k] !== DEFAULT_FORMAT_OPTIONS[k],
    );
    if (differs) payload.o = o;
  }
  const json = JSON.stringify(payload);
  if (json.length > MAX_SHARE_JSON_CHARS) return { ok: false, reason: 'too-large' };
  return { ok: true, hash: `#${CURRENT_VERSION}:${compressToURI(json)}` };
}

type Decoder = (payload: string) => DecodeResult;

const error = (code: ShareErrorCode): DecodeResult => ({ kind: 'error', code });

function decodeV1(payload: string): DecodeResult {
  let encoded = payload;
  // Some chat apps percent-encode `$` or `+`. The alphabet has no `%`, so this can't misread a link.
  if (encoded.includes('%')) {
    try {
      encoded = decodeURIComponent(encoded);
    } catch {
      return error('corrupt');
    }
    if (encoded.length > MAX_SHARE_FRAGMENT_CHARS) return error('too-long');
  }
  const json = decompressFromURI(encoded, MAX_SHARE_JSON_CHARS);
  if (!json.ok) return error(json.reason === 'too-large' ? 'too-large' : 'corrupt');

  let parsed: unknown;
  try {
    parsed = JSON.parse(json.text);
  } catch {
    return error('corrupt');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return error('corrupt');
  }
  const t: unknown = Object.hasOwn(parsed, 't') ? (parsed as { t: unknown }).t : undefined;
  if (typeof t !== 'string') return error('corrupt');
  if (t === '') return error('empty');
  let options: Partial<FormatOptions> = {};
  if (Object.hasOwn(parsed, 'o')) {
    const o: unknown = (parsed as { o: unknown }).o;
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return error('corrupt');
    options = pickOptions(o);
  }
  return { kind: 'ok', text: t, options, hiddenChars: findHiddenChars(t) };
}

/** Every published version's decoder. A Map, so a version like `v__proto__` reaches nothing. */
const DECODERS: ReadonlyMap<string, Decoder> = new Map([['v1', decodeV1]]);

/**
 * Reads a URL fragment (`location.hash`). Anything that doesn't look like `#v<digits>:` isn't a
 * share link and gives `none`. Never throws.
 */
export function decodeShare(hash: string): DecodeResult {
  try {
    if (typeof hash !== 'string') return { kind: 'none' };
    const body = hash.startsWith('#') ? hash.slice(1) : hash;
    const colon = body.indexOf(':');
    if (colon < 2 || body.charCodeAt(0) !== 0x76 /* v */) return { kind: 'none' };
    const version = body.slice(0, colon);
    for (let i = 1; i < version.length; i++) {
      const c = version.charCodeAt(i);
      if (c < 0x30 || c > 0x39) return { kind: 'none' };
    }
    const decoder = DECODERS.get(version);
    if (!decoder) return error('unknown-version');
    const payload = body.slice(colon + 1);
    if (payload.length > MAX_SHARE_FRAGMENT_CHARS) return error('too-long');
    if (payload === '') return error('corrupt');
    return decoder(payload);
  } catch {
    return error('corrupt'); // defensive: nothing above is expected to throw
  }
}

/** One line for the banner: how many hidden characters, and which kinds (labels only). */
export function describeHiddenChars(matches: readonly HiddenCharMatch[]): string {
  const kinds = [...new Set(matches.map((m) => m.label))];
  const count = matches.length;
  const noun = count === 1 ? 'character' : 'characters';
  const shown = kinds.slice(0, 4).join('; ');
  const more = kinds.length > 4 ? `; and ${kinds.length - 4} more kinds` : '';
  return `Warning: this shared search contains ${count} hidden or look-alike ${noun} (${shown}${more}). They can make a search look different from what it does. Each one is marked in the editor: hover over a mark, or move the cursor next to it, to see what it is.`;
}

/**
 * Whether a share link that arrived while the page was open (hashchange) must ask before it replaces
 * the editor text: only a link that opens, over text the user edited, that it would change. Errors
 * are just reported, and unedited text (an example or an earlier link) is replaced without asking.
 */
export function mustAskBeforeOpening(
  result: DecodeResult,
  edited: boolean,
  currentText: string,
): boolean {
  return edited && result.kind === 'ok' && result.text !== currentText;
}

/** Status line text after a share link opened. */
export function loadedMessage(options: Partial<FormatOptions>): string {
  return Object.keys(options).length > 0
    ? 'Opened a shared search. Its formatting settings apply to this page only: open Settings to keep them.'
    : 'Opened a shared search. Press Format to tidy it.';
}
