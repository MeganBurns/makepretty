import { DEFAULT_FORMAT_OPTIONS, type FormatOptions } from '@makepretty/core';
import fc from 'fast-check';
import LZString from 'lz-string';
import { describe, expect, it, vi } from 'vitest';
import * as lz from './lz.js';
import { normalizeOptions } from '@makepretty/core';
import {
  decodeShare,
  describeHiddenChars,
  encodeShare,
  loadedMessage,
  mustAskBeforeOpening,
  MAX_SHARE_FRAGMENT_CHARS,
  MAX_SHARE_JSON_CHARS,
  SHARE_ERROR_MESSAGES,
  type DecodeResult,
} from './share.js';

const RUNS = Number(process.env.FUZZ_RUNS ?? 100);

/** A v1 link the way any v1 writer (ours or plain lz-string) makes it. */
const v1 = (payload: unknown): string =>
  `#v1:${LZString.compressToEncodedURIComponent(JSON.stringify(payload))}`;

const errorOf = (r: DecodeResult): string | undefined => (r.kind === 'error' ? r.code : undefined);

const settingsArb: fc.Arbitrary<FormatOptions> = fc.record({
  indent: fc.constantFrom(2 as const, 4 as const, 'tab' as const),
  pipePosition: fc.constantFrom('lineStart' as const, 'lineEnd' as const),
  keywordCase: fc.constantFrom('preserve' as const, 'upper' as const, 'lower' as const),
  breakLongLists: fc.boolean(),
  printWidth: fc.integer({ min: 20, max: 1000 }),
});

describe('v1 links made by this version (frozen: old links must decode forever)', () => {
  // Produced once by encodeShare and pasted here. Never regenerate: if this fails, v1 broke.
  const FROZEN = '#v1:N4IgLiBcIJYHYBMCmAPAvAdyQIwAQB9cBnMAQzCNwGMB7AVzggF8g';
  it('decodes the frozen link', () => {
    expect(decodeShare(FROZEN)).toEqual({
      kind: 'ok',
      text: 'index=web | stats count',
      options: {},
      hiddenChars: [],
    });
  });
});

describe('encodeShare / decodeShare', () => {
  it('round-trips text and options', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 400 }).filter((t) => t !== ''),
        settingsArb,
        (text, settings) => {
          const encoded = encodeShare(text, settings);
          if (!encoded.ok) throw new Error('expected ok');
          expect(encoded.hash.startsWith('#v1:')).toBe(true);
          const decoded = decodeShare(encoded.hash);
          if (decoded.kind !== 'ok') throw new Error(`expected ok, got ${decoded.kind}`);
          expect(decoded.text).toBe(text);
          expect(normalizeOptions({ ...DEFAULT_FORMAT_OPTIONS, ...decoded.options })).toEqual(
            settings,
          );
        },
      ),
      { numRuns: RUNS },
    );
  });

  it('leaves options out when they are the defaults', () => {
    const encoded = encodeShare('index=web', DEFAULT_FORMAT_OPTIONS);
    expect(encoded).toEqual(encodeShare('index=web'));
    if (!encoded.ok) throw new Error('expected ok');
    expect(decodeShare(encoded.hash)).toMatchObject({ kind: 'ok', options: {} });
    const custom = encodeShare('index=web', { ...DEFAULT_FORMAT_OPTIONS, indent: 2 });
    if (!custom.ok) throw new Error('expected ok');
    expect(decodeShare(custom.hash)).toMatchObject({ kind: 'ok', options: { indent: 2 } });
  });

  it('refuses empty and oversized text', () => {
    expect(encodeShare('')).toEqual({ ok: false, reason: 'empty' });
    expect(encodeShare('x'.repeat(MAX_SHARE_JSON_CHARS))).toEqual({
      ok: false,
      reason: 'too-large',
    });
    const fits = 'x'.repeat(MAX_SHARE_JSON_CHARS - '{"t":""}'.length);
    expect(encodeShare(fits).ok).toBe(true);
  });

  it('fits a worst-case 100 KB search under the fragment cap', () => {
    // Distinct 16-bit characters (each costs a literal, and every pair is new): about the longest
    // link a 100 KB search can make (~359,000 characters). All below U+D800, so JSON.stringify
    // escapes none of them.
    let text = '';
    for (let i = 0; text.length < MAX_SHARE_JSON_CHARS - 20; i++) {
      text += String.fromCharCode(0x100 + (i % 55_000));
    }
    const encoded = encodeShare(text);
    if (!encoded.ok) throw new Error('expected ok');
    expect(encoded.hash.length).toBeGreaterThan(300_000);
    expect(encoded.hash.length).toBeLessThan(MAX_SHARE_FRAGMENT_CHARS);
    expect(decodeShare(encoded.hash)).toMatchObject({ kind: 'ok', text });
  });

  it('reports hidden and look-alike characters', () => {
    const r = decodeShare(v1({ t: 'index=web ‮| stats​ count' }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.hiddenChars.map((m) => m.codePoint)).toEqual([0x202e, 0x200b]);
  });
});

describe('decodeShare on hostile or broken input', () => {
  it('ignores fragments that are not share links', () => {
    for (const hash of [
      '',
      '#',
      '#top',
      '#v1',
      '#v:abc',
      '#x1:abc',
      '#version:1',
      '#v1a:abc',
      '#v__proto__:abc',
      '#vconstructor:x',
      'v',
    ]) {
      expect(decodeShare(hash), hash).toEqual({ kind: 'none' });
    }
    expect(decodeShare(undefined as unknown as string)).toEqual({ kind: 'none' });
  });

  it('rejects unknown versions with their own message', () => {
    for (const hash of [
      '#v0:abc',
      '#v2:abc',
      '#v99:abc',
      '#v01:abc',
      '#v100000000000000000000:abc',
    ]) {
      expect(errorOf(decodeShare(hash)), hash).toBe('unknown-version');
    }
  });

  it('accepts a fragment without the leading #', () => {
    expect(decodeShare(v1({ t: 'a' }).slice(1))).toMatchObject({ kind: 'ok', text: 'a' });
  });

  it('rejects a fragment over the cap before decompressing anything', () => {
    const spy = vi.spyOn(lz, 'decompressFromURI');
    expect(errorOf(decodeShare(`#v1:${'A'.repeat(MAX_SHARE_FRAGMENT_CHARS + 1)}`))).toBe(
      'too-long',
    );
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('rejects a link that decompresses past 100 KB', () => {
    const big = `#v1:${LZString.compressToEncodedURIComponent(JSON.stringify({ t: 'x'.repeat(MAX_SHARE_JSON_CHARS) }))}`;
    expect(big.length).toBeLessThan(2_000); // tiny link, big payload
    expect(errorOf(decodeShare(big))).toBe('too-large');
  });

  it('rejects damaged, truncated and garbage links as corrupt', () => {
    const good = v1({ t: 'index=web | stats count by host' });
    expect(errorOf(decodeShare(good.slice(0, -3)))).toBe('corrupt');
    expect(errorOf(decodeShare('#v1:'))).toBe('corrupt');
    expect(errorOf(decodeShare('#v1:!!!!'))).toBe('corrupt');
    expect(errorOf(decodeShare('#v1:%E0%A4%A'))).toBe('corrupt'); // bad percent-encoding
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (s) => {
        const r = decodeShare(`#v1:${s}`);
        expect(['ok', 'error']).toContain(r.kind);
      }),
      { numRuns: RUNS },
    );
  });

  it('reads a link whose $ or + were percent-encoded', () => {
    let text = 'index=web';
    let encoded = encodeShare(text);
    for (let i = 0; encoded.ok && !/[$+]/.test(encoded.hash); i++) {
      text = `index=web${'~'.repeat(i)}${i}`;
      encoded = encodeShare(text);
    }
    if (!encoded.ok) throw new Error('expected ok');
    const escaped = encoded.hash.replaceAll('$', '%24').replaceAll('+', '%2B');
    expect(escaped).not.toBe(encoded.hash);
    expect(decodeShare(escaped)).toMatchObject({ kind: 'ok', text });
  });

  it('rejects JSON of the wrong shape', () => {
    const notJson = `#v1:${LZString.compressToEncodedURIComponent('{t:')}`;
    expect(errorOf(decodeShare(notJson))).toBe('corrupt');
    for (const payload of [
      null,
      1,
      'text',
      ['t'],
      {},
      { t: 1 },
      { t: null },
      { text: 'a' },
      { t: 'a', o: 'x' },
      { t: 'a', o: [] },
      { t: 'a', o: null },
    ]) {
      expect(errorOf(decodeShare(v1(payload))), JSON.stringify(payload)).toBe('corrupt');
    }
    expect(errorOf(decodeShare(v1({ t: '' })))).toBe('empty');
  });

  it('reads t only as an own property', () => {
    expect(
      errorOf(
        decodeShare(`#v1:${LZString.compressToEncodedURIComponent('{"__proto__":{"t":"x"}}')}`),
      ),
    ).toBe('corrupt');
  });

  it('keeps only valid, known options, and never pollutes prototypes', () => {
    const json =
      '{"t":"a","o":{"__proto__":{"polluted":1,"indent":"tab"},"constructor":{"prototype":{"polluted":1}},"indent":2,"printWidth":5,"keywordCase":"shout","pipePosition":"lineEnd","breakLongLists":"yes","extra":1}}';
    const r = decodeShare(`#v1:${LZString.compressToEncodedURIComponent(json)}`);
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.options).toEqual({ indent: 2, pipePosition: 'lineEnd' });
    expect(Object.getPrototypeOf(r.options)).toBe(Object.prototype);
    expect(Object.keys(r.options)).toEqual(['indent', 'pipePosition']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('ignores unknown top-level keys', () => {
    expect(decodeShare(v1({ t: 'a', future: { x: 1 } }))).toMatchObject({ kind: 'ok', text: 'a' });
  });

  it('never throws on any fragment', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        for (const hash of [s, `#${s}`, `#v1:${s}`, `#v2:${s}`])
          expect(() => decodeShare(hash)).not.toThrow();
      }),
      { numRuns: RUNS },
    );
  });
});

describe('messages', () => {
  it('never contain anything from the link', () => {
    for (const message of Object.values(SHARE_ERROR_MESSAGES)) {
      expect(message).not.toMatch(/v1:|\$\{/);
      expect(message).toMatch(/ready to use\.$/);
    }
  });

  it('describes hidden characters by kind, not by text', () => {
    const r = decodeShare(v1({ t: 'a‮b‮c​d' }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    const line = describeHiddenChars(r.hiddenChars);
    expect(line).toContain('3 hidden or look-alike characters');
    expect(line).toContain('hover over a mark, or move the cursor next to it');
    expect(line).toContain('Right-to-left override');
    expect(line).toContain('Zero-width space');
    expect(line.match(/Right-to-left override/g)).toHaveLength(1);
    expect(line).not.toMatch(/[abcd]\b.*[abcd]\b.*[abcd]\b.*[abcd]\b.*‮/);

    const many = decodeShare(v1({ t: '‪‫‬‭‮​' }));
    if (many.kind !== 'ok') throw new Error('expected ok');
    expect(describeHiddenChars(many.hiddenChars)).toContain('and 2 more kinds');
    const one = decodeShare(v1({ t: 'a b' }));
    if (one.kind !== 'ok') throw new Error('expected ok');
    expect(describeHiddenChars(one.hiddenChars)).toContain('1 hidden or look-alike character (');
  });

  it('says when the link brought its own settings', () => {
    expect(loadedMessage({})).toContain('Press Format');
    expect(loadedMessage({ indent: 2 })).toContain('this page only');
  });
});

describe('mustAskBeforeOpening', () => {
  const ok = decodeShare(v1({ t: 'index=new' }));
  const bad = decodeShare('#v1:@@@');

  it('asks only for a link that opens, over edited text it would change', () => {
    expect(mustAskBeforeOpening(ok, true, 'index=mine')).toBe(true);
    expect(mustAskBeforeOpening(ok, false, 'index=mine')).toBe(false);
    expect(mustAskBeforeOpening(ok, true, 'index=new')).toBe(false);
  });

  it('never asks for a broken link or a fragment that is not a link', () => {
    expect(bad.kind).toBe('error');
    expect(mustAskBeforeOpening(bad, true, 'index=mine')).toBe(false);
    expect(mustAskBeforeOpening(decodeShare('#top'), true, 'index=mine')).toBe(false);
  });
});
