import { describe, expect, it } from 'vitest';
import { getCommand, isCommand, commandsByCategory, DICTIONARY_VERSION } from './commands.js';

describe('commands', () => {
  it('looks up a known command case-insensitively', () => {
    expect(getCommand('stats')?.name).toBe('stats');
    expect(getCommand('STATS')?.name).toBe('stats');
    expect(getCommand('Stats')?.name).toBe('stats');
  });

  it('returns undefined for an unknown command', () => {
    expect(getCommand('notarealcommand')).toBeUndefined();
  });

  it('isCommand matches getCommand, case-insensitively', () => {
    expect(isCommand('lookup')).toBe(true);
    expect(isCommand('LOOKUP')).toBe(true);
    expect(isCommand('notarealcommand')).toBe(false);
  });

  it('a command carries its category, args and a non-empty description', () => {
    const stats = getCommand('stats');
    expect(stats).toMatchObject({ category: 'transforming', args: ['by'] });
    expect(stats?.description.length).toBeGreaterThan(0);
    expect(stats?.description.length).toBeLessThanOrEqual(120);
  });

  it('commandsByCategory groups every command and includes every category key', () => {
    const grouped = commandsByCategory();
    expect(Object.keys(grouped).sort()).toEqual(
      ['dataset', 'generating', 'orchestrating', 'streaming', 'transforming'].sort(),
    );
    const total = Object.values(grouped).reduce((sum, list) => sum + list.length, 0);
    expect(total).toBeGreaterThanOrEqual(80);
    for (const command of grouped.transforming) {
      expect(command.category).toBe('transforming');
    }
  });

  it('DICTIONARY_VERSION is a YYYY-MM string', () => {
    expect(DICTIONARY_VERSION).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
  });
});
