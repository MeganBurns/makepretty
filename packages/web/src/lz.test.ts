// The share-link codec against the real lz-string 1.5.0 (devDependency, never shipped): same output,
// and each side reads the other's. Plus the hostile-input cases lz-string itself doesn't guard.
import fc from 'fast-check';
import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { compressToURI, decompressFromURI } from './lz.js';

const RUNS = Number(process.env.FUZZ_RUNS ?? 100);
const BIG = 10_000_000;

/** Full UTF-16 range, including lone surrogates (lz-string works on code units). */
const anyText = fc.string({
  unit: fc.integer({ min: 0, max: 0xffff }).map((c) => String.fromCharCode(c)),
  maxLength: 300,
});
/** Repetitive SPL-ish text, which exercises long dictionary entries and code-width growth. */
const splText = fc
  .array(
    fc.constantFrom(
      'index=web ',
      '| stats count by host ',
      '"quoted" ',
      '`macro` ',
      '[search x] ',
      'é',
      '😀',
      '\n',
    ),
    {
      maxLength: 200,
    },
  )
  .map((parts) => parts.join(''));

describe('compressToURI', () => {
  it('produces exactly what lz-string produces', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, splText), (text) => {
        expect(compressToURI(text)).toBe(LZString.compressToEncodedURIComponent(text));
      }),
      { numRuns: RUNS },
    );
  });

  it('matches lz-string across code-width growth on long input', () => {
    let text = '';
    for (let i = 0; i < 5_000; i++) text += String.fromCharCode(32 + ((i * 7919) % 20000));
    expect(compressToURI(text)).toBe(LZString.compressToEncodedURIComponent(text));
  });

  it('only uses the URI-safe alphabet', () => {
    expect(compressToURI('index=web | stats count 😀 ' + '\u0000￿')).toMatch(/^[A-Za-z0-9+$-]+$/);
  });
});

describe('decompressFromURI', () => {
  it('round-trips our own output', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, splText), (text) => {
        expect(decompressFromURI(compressToURI(text), BIG)).toEqual({ ok: true, text });
      }),
      { numRuns: RUNS },
    );
  });

  it('reads links made by lz-string, and lz-string reads ours', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, splText), (text) => {
        expect(decompressFromURI(LZString.compressToEncodedURIComponent(text), BIG)).toEqual({
          ok: true,
          text,
        });
        expect(LZString.decompressFromEncodedURIComponent(compressToURI(text))).toBe(text);
      }),
      { numRuns: RUNS },
    );
  });

  it('decodes the empty string', () => {
    expect(decompressFromURI(compressToURI(''), BIG)).toEqual({ ok: true, text: '' });
  });

  it('reads a space as + (some apps turn + into a space)', () => {
    const text = 'x'.repeat(10) + '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~';
    let encoded = '';
    for (let i = 0; i < 200 && !encoded.includes('+'); i++)
      encoded = compressToURI(text + String(i));
    expect(encoded).toContain('+');
    const spaced = encoded.replaceAll('+', ' ');
    const back = decompressFromURI(spaced, BIG);
    expect(back.ok).toBe(true);
  });

  it('rejects empty input and characters outside the alphabet', () => {
    expect(decompressFromURI('', BIG)).toEqual({ ok: false, reason: 'invalid' });
    const good = compressToURI('index=web | stats count');
    for (const bad of ['=', '/', '%', '!', 'é', '\u0000', '😀']) {
      expect(decompressFromURI(good.slice(0, 3) + bad + good.slice(4), BIG)).toMatchObject({
        ok: false,
      });
    }
  });

  it('rejects every truncated link (never a wrong or partial result)', () => {
    const text =
      'index=web sourcetype=access_combined | stats count by host, status | sort - count';
    const encoded = compressToURI(text);
    for (let cut = 1; cut < encoded.length; cut++) {
      const r = decompressFromURI(encoded.slice(0, cut), BIG);
      // A cut inside the final padding character can still hold the whole stream.
      if (r.ok) expect(r.text).toBe(text);
      else expect(r.reason).toBe('invalid');
    }
    expect(decompressFromURI(encoded.slice(0, encoded.length - 2), BIG).ok).toBe(false);
  });

  it('rejects a first code of 3 and codes that refer to nothing', () => {
    // 2-bit first code 3 (bits 1,1): 'w' = 0b110000.
    expect(decompressFromURI('w', BIG)).toEqual({ ok: false, reason: 'invalid' });
    // A literal 'a' then a 3-bit code 7 (> dictSize 5): bits 00 10000110 111 ...
    expect(decompressFromURI(bitsToURI('00' + '10000110' + '111' + '0'.repeat(10)), BIG)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('never throws on garbage', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 500 }), (s) => {
        const r = decompressFromURI(s, 10_000);
        expect(typeof r.ok).toBe('boolean');
      }),
      { numRuns: RUNS },
    );
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$'),
          {
            maxLength: 500,
          },
        ),
        (chars) => {
          const r = decompressFromURI(chars.join(''), 10_000);
          if (r.ok) expect(r.text.length).toBeLessThanOrEqual(10_000);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it('stops a decompression bomb at the cap, quickly', () => {
    const bomb = bombLink(40_000);
    // The same stream, uncapped, would expand to about codes²/2 characters (here ~10⁹).
    const t0 = performance.now();
    const r = decompressFromURI(bomb, 102_400);
    const ms = performance.now() - t0;
    expect(r).toEqual({ ok: false, reason: 'too-large' });
    expect(ms).toBeLessThan(500);
  });

  it('decodes a small bomb exactly as lz-string does, and caps at the limit', () => {
    const small = bombLink(30);
    const expected = LZString.decompressFromEncodedURIComponent(small);
    expect(expected.length).toBe((31 * 32) / 2); // 1 + 2 + 3 + … + 31: quadratic growth
    expect(decompressFromURI(small, BIG)).toEqual({ ok: true, text: expected });
    expect(decompressFromURI(small, expected.length)).toEqual({ ok: true, text: expected });
    expect(decompressFromURI(small, expected.length - 1)).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });
});

/** Packs a bit string (first bit = most significant bit of the first character) into the alphabet. */
function bitsToURI(bits: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';
  let out = '';
  for (let i = 0; i < bits.length; i += 6)
    out += alphabet[parseInt(bits.slice(i, i + 6).padEnd(6, '0'), 2)];
  return out;
}

/**
 * A crafted stream: one literal 'a', then `codes` codes that each refer to the entry about to be
 * created (c === dictSize), so entry k is k+1 characters long and output grows quadratically.
 */
function bombLink(codes: number): string {
  let bits = '';
  const put = (value: number, width: number): void => {
    for (let i = 0; i < width; i++) bits += (value >> i) & 1 ? '1' : '0';
  };
  let numBits = 3;
  let enlargeIn = 4;
  let dictSize = 4;
  put(0, 2); // literal, 8 bits
  put(97, 8);
  const step = (): void => {
    enlargeIn--;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
  };
  for (let k = 0; k < codes; k++) {
    put(dictSize, numBits);
    dictSize++;
    step();
  }
  put(2, numBits);
  return bitsToURI(bits);
}
