import { describe, expect, it } from 'vitest';
import { STYLE_VERSION } from './index.js';

describe('core', () => {
  it('exports a positive integer STYLE_VERSION', () => {
    expect(Number.isInteger(STYLE_VERSION)).toBe(true);
    expect(STYLE_VERSION).toBeGreaterThan(0);
  });
});
