import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compileDictionary,
  renderGeneratedModule,
  DictionaryValidationError,
} from './compile-commands.ts';

const schema = JSON.parse(
  readFileSync(new URL('../data/commands.schema.json', import.meta.url), 'utf8'),
) as object;

const validYaml = `
dictionaryVersion: '2026-12'
commands:
  - name: stats
    category: transforming
    args: [by]
    description: Computes aggregate statistics grouped by field.
`;

describe('compileDictionary', () => {
  it('compiles a valid document', () => {
    const dictionary = compileDictionary(validYaml, schema);
    expect(dictionary.dictionaryVersion).toBe('2026-12');
    expect(dictionary.commands).toHaveLength(1);
    expect(dictionary.commands[0]).toMatchObject({ name: 'stats', category: 'transforming' });
  });

  it('rejects invalid YAML syntax', () => {
    expect(() => compileDictionary('dictionaryVersion: [unclosed', schema)).toThrow(
      DictionaryValidationError,
    );
  });

  it('rejects a name that is not lowercase', () => {
    const yaml = validYaml.replace('name: stats', 'name: Stats');
    expect(() => compileDictionary(yaml, schema)).toThrow(/does not match its schema/);
  });

  it('rejects an unknown category', () => {
    const yaml = validYaml.replace('category: transforming', 'category: aggregating');
    expect(() => compileDictionary(yaml, schema)).toThrow(/does not match its schema/);
  });

  it('rejects an empty description', () => {
    const yaml = validYaml.replace(
      'description: Computes aggregate statistics grouped by field.',
      'description: ""',
    );
    expect(() => compileDictionary(yaml, schema)).toThrow(/does not match its schema/);
  });

  it('rejects a description over 120 characters', () => {
    const longDescription = 'x'.repeat(121);
    const yaml = validYaml.replace(
      'description: Computes aggregate statistics grouped by field.',
      `description: ${longDescription}`,
    );
    expect(() => compileDictionary(yaml, schema)).toThrow(/does not match its schema/);
  });

  it('rejects an unknown top-level or command field (additionalProperties: false)', () => {
    const yaml = validYaml.replace('args: [by]', 'args: [by]\n    extra: oops');
    expect(() => compileDictionary(yaml, schema)).toThrow(/does not match its schema/);
  });

  it('rejects two commands sharing the same name', () => {
    const yaml = `
dictionaryVersion: '2026-12'
commands:
  - name: stats
    category: transforming
    args: []
    description: First.
  - name: stats
    category: transforming
    args: []
    description: Second.
`;
    expect(() => compileDictionary(yaml, schema)).toThrow(/duplicate command name/);
  });

  it('accepts optional deprecated and spl2 flags', () => {
    const yaml = `
dictionaryVersion: '2026-12'
commands:
  - name: oldcmd
    category: streaming
    args: []
    deprecated: true
    spl2: false
    description: A retired command, kept for reference.
`;
    const dictionary = compileDictionary(yaml, schema);
    expect(dictionary.commands[0]).toMatchObject({ deprecated: true, spl2: false });
  });
});

describe('renderGeneratedModule', () => {
  it('renders a module exporting DICTIONARY_VERSION and RAW_COMMANDS', () => {
    const dictionary = compileDictionary(validYaml, schema);
    const source = renderGeneratedModule(dictionary);
    expect(source).toContain('AUTO-GENERATED');
    expect(source).toContain(`export const DICTIONARY_VERSION = "2026-12";`);
    expect(source).toContain('export const RAW_COMMANDS');
    expect(source).toContain('"name": "stats"');
  });
});

describe('committed generated output', () => {
  // packages/core/src/generated/commands-data.ts is committed to git (so it's present without a
  // build step, e.g. for ESLint's type-aware linting). This test never writes to it — it only
  // compares — so a forgotten `npm run generate` after editing commands.yaml is caught by plain
  // `npm run test`, in CI, instead of silently shipping stale data.
  it('matches a fresh compile of the real data/commands.yaml', () => {
    const yamlText = readFileSync(new URL('../data/commands.yaml', import.meta.url), 'utf8');
    const expected = renderGeneratedModule(compileDictionary(yamlText, schema));

    let actual: string;
    try {
      actual = readFileSync(new URL('../src/generated/commands-data.ts', import.meta.url), 'utf8');
    } catch {
      throw new Error(
        'packages/core/src/generated/commands-data.ts is missing. Run `npm run generate` and commit the result.',
      );
    }

    expect(
      actual,
      'packages/core/src/generated/commands-data.ts is out of date with data/commands.yaml. Run `npm run generate`, review the diff, and commit the result.',
    ).toBe(expected);
  });
});
