// The share-link codec: lz-string's "encoded URI component" format, implemented here so the decoder
// can stop at a size cap (docs/adr/0012-share-link-codec.md). A port of lz-string 1.5.0's
// `compressToEncodedURIComponent` / `decompressFromEncodedURIComponent` (MIT, Copyright (c) 2013
// pieroxy; see THIRD_PARTY_NOTICES.md). Output is identical to lz-string's, which a test proves
// against the real package in both directions.
//
// Why not the package itself: its LZW-style dictionary lets a crafted link expand roughly n²/2 for n
// codes, and it only returns once it has built the whole string, so nothing can check the size
// before memory runs out. This decoder counts output as it goes and gives up past `maxChars`.
// Each new dictionary entry is the previous output entry plus one character, so total work and
// memory stay proportional to `maxChars` plus the input length.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';
const BITS_PER_CHAR = 6;

/** Six-bit value of each alphabet character, -1 for anything else. Indexed by char code < 128. */
const REVERSE: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) table[ALPHABET.charCodeAt(i)] = i;
  return table;
})();

/** Appends values bit by bit (least significant first, as lz-string does), six bits per character. */
class BitWriter {
  private readonly out: string[] = [];
  private val = 0;
  private position = 0;

  write(value: number, bits: number): void {
    let v = value;
    for (let i = 0; i < bits; i++) {
      this.val = (this.val << 1) | (v & 1);
      v >>= 1;
      if (this.position === BITS_PER_CHAR - 1) {
        this.position = 0;
        this.out.push(ALPHABET.charAt(this.val));
        this.val = 0;
      } else {
        this.position++;
      }
    }
  }

  /** Pads the last character with zero bits (lz-string always emits one more character). */
  finish(): string {
    for (;;) {
      this.val <<= 1;
      if (this.position === BITS_PER_CHAR - 1) {
        this.out.push(ALPHABET.charAt(this.val));
        break;
      }
      this.position++;
    }
    return this.out.join('');
  }
}

/** Same output as lz-string 1.5.0's `compressToEncodedURIComponent`. */
export function compressToURI(input: string): string {
  const dictionary = new Map<string, number>();
  const toCreate = new Set<string>();
  const out = new BitWriter();
  let w = '';
  let enlargeIn = 2; // compensates for the first entry, which doesn't count
  let dictSize = 3;
  let numBits = 2;

  const grow = (): void => {
    enlargeIn--;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
  };
  /** Writes the code for `w`, introducing it as a literal the first time it is used. */
  const emit = (): void => {
    if (toCreate.has(w)) {
      const code = w.charCodeAt(0);
      if (code < 256) {
        out.write(0, numBits);
        out.write(code, 8);
      } else {
        out.write(1, numBits);
        out.write(code, 16);
      }
      grow();
      toCreate.delete(w);
    } else {
      out.write(dictionary.get(w) ?? 0, numBits);
    }
    grow();
  };

  for (let i = 0; i < input.length; i++) {
    const c = input.charAt(i);
    if (!dictionary.has(c)) {
      dictionary.set(c, dictSize++);
      toCreate.add(c);
    }
    const wc = w + c;
    if (dictionary.has(wc)) {
      w = wc;
    } else {
      emit();
      dictionary.set(wc, dictSize++);
      w = c;
    }
  }
  if (w !== '') emit();
  out.write(2, numBits); // end of stream
  return out.finish();
}

export type DecompressResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: 'invalid' | 'too-large' };

const INVALID: DecompressResult = Object.freeze({ ok: false, reason: 'invalid' });
const TOO_LARGE: DecompressResult = Object.freeze({ ok: false, reason: 'too-large' });

/**
 * Decodes lz-string's encoded-URI format. Never throws. Returns `invalid` for a character outside
 * the alphabet, a code that refers to nothing, or input that ends before the end-of-stream marker
 * (a link cut short); `too-large` as soon as the output would pass `maxChars` UTF-16 code units.
 * Like lz-string, a space is read as `+` (some apps turn `+` into a space).
 */
export function decompressFromURI(input: string, maxChars: number): DecompressResult {
  try {
    return decode(input, maxChars);
  } catch {
    return INVALID; // defensive: nothing above is expected to throw
  }
}

function decode(input: string, maxChars: number): DecompressResult {
  const length = input.length;
  if (length === 0) return INVALID;
  let index = 0; // next character to load
  let val = 0;
  let position = 0; // bit mask into `val`; 0 means "load the next character"
  let truncated = false;

  const readBits = (count: number): number => {
    let bits = 0;
    for (let i = 0; i < count; i++) {
      if (position === 0) {
        if (index >= length) {
          truncated = true;
          return 0;
        }
        const code = input.charCodeAt(index++);
        const v = code === 32 ? REVERSE[43] : code < 128 ? REVERSE[code] : -1;
        if (v === undefined || v < 0) {
          truncated = true; // reported as invalid either way
          return 0;
        }
        val = v;
        position = 1 << (BITS_PER_CHAR - 1);
      }
      if ((val & position) !== 0) bits |= 1 << i;
      position >>= 1;
    }
    return bits;
  };

  const dictionary: string[] = ['', '', '']; // codes 0–2 are control codes, never looked up
  let dictSize = 4;
  let numBits = 3;
  let enlargeIn = 4;

  const first = readBits(2);
  if (truncated) return INVALID;
  let w: string;
  if (first === 2) return { ok: true, text: '' };
  if (first === 0) w = String.fromCharCode(readBits(8));
  else if (first === 1) w = String.fromCharCode(readBits(16));
  else return INVALID; // lz-string would emit "undefined" here
  if (truncated) return INVALID;
  dictionary[3] = w;
  const result: string[] = [w];
  let total = w.length;

  for (;;) {
    let c = readBits(numBits);
    if (truncated) return INVALID;
    if (c === 2) return { ok: true, text: result.join('') };
    if (c === 0 || c === 1) {
      const literal = String.fromCharCode(readBits(c === 0 ? 8 : 16));
      if (truncated) return INVALID;
      dictionary[dictSize++] = literal;
      c = dictSize - 1;
      enlargeIn--;
    }
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }

    let entry: string;
    if (c < dictSize && c > 2) entry = dictionary[c] ?? '';
    else if (c === dictSize) entry = w + w.charAt(0);
    else return INVALID;

    total += entry.length;
    if (total > maxChars) return TOO_LARGE;
    result.push(entry);

    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
  }
}
