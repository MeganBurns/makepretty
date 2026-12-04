// Proves the CLAUDE.md §4 Node-builtin import ban (packages/core/src, outside *.test.ts) actually
// fires, and that its *.test.ts exception actually works, so a config change can't silently break
// either half. See eslint.config.js and eslint.core-bans.js.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { banRules } from '../eslint.bans.js';
import {
  coreSrcDynamicImportBan,
  coreSrcImportOptions,
  webImportOptions,
} from '../eslint.core-bans.js';

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ['**/*.ts'],
      languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    },
    {
      files: ['packages/core/**'],
      rules: { 'no-restricted-imports': ['error', webImportOptions] },
    },
    {
      files: ['packages/core/src/**/*.ts'],
      ignores: ['packages/core/src/**/*.test.ts'],
      rules: {
        'no-restricted-imports': ['error', coreSrcImportOptions],
        'no-restricted-syntax': [
          'error',
          ...banRules['no-restricted-syntax'].slice(1),
          coreSrcDynamicImportBan,
        ],
      },
    },
  ],
});

async function errorRules(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId);
}

describe('core Node-builtin import ban (CLAUDE.md §4)', () => {
  it('rejects a bare Node builtin import in non-test core source', async () => {
    expect(await errorRules("import fs from 'fs';", 'packages/core/src/lexer.ts')).toContain(
      'no-restricted-imports',
    );
  });

  it("rejects a 'node:'-prefixed import in non-test core source", async () => {
    expect(
      await errorRules("import process from 'node:process';", 'packages/core/src/lexer.ts'),
    ).toContain('no-restricted-imports');
  });

  it('rejects a node: subpath import in non-test core source', async () => {
    expect(
      await errorRules(
        "import { readFile } from 'node:fs/promises';",
        'packages/core/src/lexer.ts',
      ),
    ).toContain('no-restricted-imports');
  });

  it('still rejects a web import in non-test core source (the union did not drop it)', async () => {
    expect(
      await errorRules("import { mount } from '@makepretty/web';", 'packages/core/src/lexer.ts'),
    ).toContain('no-restricted-imports');
  });

  it('allows the same Node builtin import in a *.test.ts file', async () => {
    expect(
      await errorRules("import process from 'node:process';", 'packages/core/src/lexer.test.ts'),
    ).toEqual([]);
  });

  it('still rejects a web import in a *.test.ts file', async () => {
    expect(
      await errorRules(
        "import { mount } from '@makepretty/web';",
        'packages/core/src/lexer.test.ts',
      ),
    ).toContain('no-restricted-imports');
  });

  it('allows ordinary relative imports in non-test core source', async () => {
    expect(
      await errorRules("import { tokenize } from './lexer.js';", 'packages/core/src/parser.ts'),
    ).toEqual([]);
  });

  it('rejects a dynamic import() of a bare Node builtin in non-test core source', async () => {
    expect(
      await errorRules(
        "export async function f() { const fs = await import('fs'); return fs.readFileSync; }",
        'packages/core/src/lexer.ts',
      ),
    ).toContain('no-restricted-syntax');
  });

  it('rejects a dynamic import() of a node: subpath builtin in non-test core source', async () => {
    expect(
      await errorRules(
        "export async function f() { return import('node:fs/promises'); }",
        'packages/core/src/lexer.ts',
      ),
    ).toContain('no-restricted-syntax');
  });

  it('allows a dynamic import() of a relative module in non-test core source', async () => {
    expect(
      await errorRules(
        "export async function f() { return import('./lexer.js'); }",
        'packages/core/src/parser.ts',
      ),
    ).toEqual([]);
  });

  it('allows a dynamic import() of a Node builtin in a *.test.ts file', async () => {
    expect(
      await errorRules(
        "export async function f() { return import('node:fs'); }",
        'packages/core/src/lexer.test.ts',
      ),
    ).toEqual([]);
  });

  it('still rejects the Function constructor in non-test core source (the union did not drop it)', async () => {
    expect(
      await errorRules("const f = new Function('return 1');", 'packages/core/src/lexer.ts'),
    ).toContain('no-restricted-syntax');
  });
});
