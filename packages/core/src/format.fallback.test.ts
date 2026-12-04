import { afterEach, describe, expect, it, vi } from 'vitest';
import { format, minify } from './format.js';

// Proves the §5 fallback: when verify() rejects the printer's output, or anything inside throws,
// format() and minify() return the original text unchanged plus a diagnostic, and never throw.
// Separate file because vi.mock replaces the module for every test in the file (vi.mock is hoisted
// above the imports, so format.js sees the mocked modules).

const mocks = vi.hoisted(() => ({ verifyFails: false, printThrows: false }));

vi.mock('./verify.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./verify.js')>();
  return {
    ...actual,
    verifyTokens: (...args: Parameters<typeof actual.verifyTokens>) =>
      mocks.verifyFails ? { ok: false, start: 3, end: 5 } : actual.verifyTokens(...args),
  };
});

vi.mock('./printer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./printer.js')>();
  return {
    ...actual,
    print: (...args: Parameters<typeof actual.print>) => {
      if (mocks.printThrows) throw new Error('printer exploded on SECRET_query_text');
      return actual.print(...args);
    },
  };
});

const input = 'index=main   | stats count by host';

afterEach(() => {
  mocks.verifyFails = false;
  mocks.printThrows = false;
});

describe('format fallback', () => {
  it('formats normally while verify passes (the mocks are inert by default)', () => {
    expect(format(input).text).toBe('index=main\n| stats count by host');
  });

  it('returns the original text plus verify-failed when verify fails', () => {
    mocks.verifyFails = true;
    const result = format(input);
    expect(result.text).toBe(input);
    expect(result.formatted).toBe(false);
    expect(result.diagnostics).toEqual([
      {
        code: 'verify-failed',
        message: "Couldn't format safely — please report this query.",
        start: 3,
        end: 5,
      },
    ]);
  });

  it('minify returns the original text plus verify-failed when verify fails', () => {
    mocks.verifyFails = true;
    const result = minify(input);
    expect(result.text).toBe(input);
    expect(result.formatted).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toEqual(['verify-failed']);
  });

  it('returns the original text plus internal-error when the printer throws, without throwing', () => {
    mocks.printThrows = true;
    let result: ReturnType<typeof format> | undefined;
    expect(() => {
      result = format(input);
    }).not.toThrow();
    expect(result?.text).toBe(input);
    expect(result?.formatted).toBe(false);
    expect(result?.diagnostics.map((d) => d.code)).toEqual(['internal-error']);
    // The error's own message may hold query text, so it is never copied into a diagnostic.
    expect(JSON.stringify(result?.diagnostics)).not.toContain('SECRET');
  });
});
