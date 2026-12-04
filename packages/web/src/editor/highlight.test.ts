import { Decoration } from '@codemirror/view';
import { describe, expect, it, vi } from 'vitest';
import { tokenize, type Token } from '@makepretty/core';
import { buildDecorations, classNameForToken, computeCommandPositions } from './highlight.js';

// Today's commands.yaml has no `deprecated: true` entry (CLAUDE.md), so the deprecated-marking
// branch is exercised against a stubbed dictionary entry rather than a real one. `tokenize` is
// wrapped as a mock (defaulting to the real implementation) so one test below can override its
// return value to simulate a core regression, without affecting every other test in this file.
vi.mock('@makepretty/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@makepretty/core')>();
  return {
    ...actual,
    isCommand: (name: string) => name.toLowerCase() === 'oldcmd' || actual.isCommand(name),
    getCommand: (name: string) =>
      name.toLowerCase() === 'oldcmd'
        ? { name: 'oldcmd', category: 'streaming', args: [], deprecated: true, description: 'x' }
        : actual.getCommand(name),
    tokenize: vi.fn(actual.tokenize),
  };
});

function classesFor(input: string): string[] {
  const tokens = tokenize(input);
  const positions = computeCommandPositions(tokens);
  return tokens.map((t, i) => classNameForToken(t, { isCommandPosition: positions[i]! }));
}

describe('computeCommandPositions', () => {
  it('flags the first word and the word after each pipe', () => {
    const tokens = tokenize('search foo | stats count by bar');
    const positions = computeCommandPositions(tokens);
    const flaggedWords = tokens
      .map((t, i) => (positions[i] && t.type === 'WORD' ? t.value : undefined))
      .filter((v): v is string => v !== undefined);
    expect(flaggedWords).toEqual(['search', 'stats']);
  });

  it('does not re-flag a command name used later as a plain value', () => {
    // "stats" here is a field value, not a command — only the one after `|` should be a command.
    const classes = classesFor('search index=stats | stats count');
    const tokens = tokenize('search index=stats | stats count');
    const statsIndices = tokens
      .map((t, i) => (t.value.toLowerCase() === 'stats' ? i : -1))
      .filter((i) => i >= 0);
    expect(statsIndices).toHaveLength(2);
    expect(classes[statsIndices[0]!]).not.toMatch(/^cm-tok-command-/);
    expect(classes[statsIndices[1]!]).toBe('cm-tok-command-transforming');
  });

  it('flags the command name right after a subsearch opening bracket too', () => {
    const tokens = tokenize('search index=a [search index=b | fields id] | fields id');
    const positions = computeCommandPositions(tokens);
    const flaggedWords = tokens
      .map((t, i) => (positions[i] && t.type === 'WORD' ? t.value : undefined))
      .filter((v): v is string => v !== undefined);
    expect(flaggedWords).toEqual(['search', 'search', 'fields', 'fields']);
  });

  it('a comment between a pipe and the command name does not hide the command', () => {
    const tokens = tokenize('| ```note``` stats count');
    const positions = computeCommandPositions(tokens);
    const statsIndex = tokens.findIndex((t) => t.value === 'stats');
    expect(positions[statsIndex]).toBe(true);
  });
});

describe('classNameForToken', () => {
  it('classifies a known command by its dictionary category', () => {
    expect(classesFor('stats count')[0]).toBe('cm-tok-command-transforming');
    expect(classesFor('search foo')[0]).toBe('cm-tok-command-generating');
  });

  it('classifies an unrecognised word in command position as neutral, not an error colour', () => {
    expect(classesFor('notarealcommand foo')[0]).toBe('cm-tok-command-unknown');
  });

  it('marks a deprecated command with an extra class, alongside its category class', () => {
    const token: Token = { type: 'WORD', value: 'oldcmd', start: 0, end: 6 };
    expect(classNameForToken(token, { isCommandPosition: true })).toBe(
      'cm-tok-command-streaming cm-tok-command-deprecated',
    );
  });

  it('maps every other token type to its own class', () => {
    const [str, field] = classesFor('"a" \'b\'').filter((c) => c !== '');
    expect(str).toBe('cm-tok-string');
    expect(field).toBe('cm-tok-field');
  });

  it('gives whitespace and newlines no class at all', () => {
    const classes = classesFor('a\nb');
    expect(classes.filter((c) => c === '')).not.toHaveLength(0);
  });

  it('never throws for any token, including UNKNOWN', () => {
    for (const token of tokenize('a‮b`m`[x](y),1 2.3 AND OR by $tok$')) {
      expect(() => classNameForToken(token, { isCommandPosition: false })).not.toThrow();
    }
  });
});

describe('buildDecorations', () => {
  it('never throws even if core returns malformed/overlapping tokens, and falls back to no decorations', () => {
    vi.mocked(tokenize).mockReturnValueOnce([
      { type: 'WORD', value: 'b', start: 5, end: 10 },
      { type: 'WORD', value: 'a', start: 0, end: 3 }, // out of order -> RangeSetBuilder.add throws
    ]);
    // The fallback logs by design; assert that exact log and keep it out of the test output.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      let result: ReturnType<typeof buildDecorations> | undefined;
      expect(() => {
        result = buildDecorations('whatever');
      }).not.toThrow();
      expect(result).toBe(Decoration.none);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith('[makepretty] highlighting failed', expect.any(Error));
    } finally {
      errorSpy.mockRestore();
    }
  });
});
