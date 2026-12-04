// Proves the CLAUDE.md §4 core import bans actually fire, and that their exceptions actually work, so
// a config change can't silently break either half:
// - Node built-ins: banned in shipped core source; allowed in *.test.ts and src/test-support/.
// - src/test-support/: test-only, so shipped core source may never import it; *.test.ts and
//   test-support itself may.
// The file scope comes from the same exports eslint.config.js uses, so this test can't drift from it.
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { banRules } from '../eslint.bans.js';
import {
  coreSrcDynamicImportBan,
  coreSrcImportOptions,
  coreSrcNonTestFiles,
  coreSrcNonTestIgnores,
  coreSrcTestSupportDynamicImportBan,
  webImportOptions,
} from '../eslint.core-bans.js';

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ['**/*.ts'],
      // Same parser as eslint.config.js, so TypeScript-only syntax (e.g. `import type`) is linted,
      // not reported as a parse error. No type information: these rules don't need it.
      languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
    },
    {
      files: ['packages/core/**'],
      rules: { 'no-restricted-imports': ['error', webImportOptions] },
    },
    {
      files: coreSrcNonTestFiles,
      ignores: coreSrcNonTestIgnores,
      rules: {
        'no-restricted-imports': ['error', coreSrcImportOptions],
        'no-restricted-syntax': [
          'error',
          ...banRules['no-restricted-syntax'].slice(1),
          coreSrcDynamicImportBan,
          coreSrcTestSupportDynamicImportBan,
        ],
      },
    },
  ],
});

async function errorRules(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((m) => m.severity === 2)
    .map((m) => m.ruleId ?? `parse error: ${m.message}`);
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

describe('core test-support import ban (CLAUDE.md §4, docs/adr/0008-parser-tree.md)', () => {
  const shipped = 'packages/core/src/parser.ts';
  const testFile = 'packages/core/src/parser.test.ts';
  const supportFile = 'packages/core/src/test-support/perf.ts';

  describe('(1) a non-test core file importing test-support is flagged', () => {
    const cases = [
      ['a named import', "import { medianMs } from './test-support/perf.js';", shipped],
      [
        'a parent-relative import from a subfolder',
        "import { extraCases } from '../test-support/tricky-inputs.js';",
        'packages/core/src/sub/x.ts',
      ],
      [
        'a re-export',
        "export { trickyInputCases } from './test-support/tricky-inputs.js';",
        shipped,
      ],
      [
        'a type-only import',
        "import type { Case } from './test-support/tricky-inputs.js';",
        shipped,
      ],
      ['the bare folder', "import * as support from './test-support';", shipped],
    ];
    for (const [name, code, file] of cases) {
      it(`rejects ${name}`, async () => {
        expect(await errorRules(code, file)).toContain('no-restricted-imports');
      });
    }

    it('rejects a dynamic import()', async () => {
      expect(
        await errorRules(
          "export async function f() { return import('./test-support/perf.js'); }",
          shipped,
        ),
      ).toContain('no-restricted-syntax');
    });
  });

  describe('(2) a non-test core file importing node:* is still flagged', () => {
    it('rejects the exact Node import test-support is exempted for', async () => {
      expect(await errorRules("import { performance } from 'node:perf_hooks';", shipped)).toContain(
        'no-restricted-imports',
      );
    });

    it('rejects the same as a dynamic import()', async () => {
      expect(
        await errorRules(
          "export async function f() { return import('node:perf_hooks'); }",
          shipped,
        ),
      ).toContain('no-restricted-syntax');
    });
  });

  describe('(3) *.test.ts and test-support files are allowed', () => {
    it('allows a *.test.ts file to import test-support', async () => {
      expect(
        await errorRules("import { medianMs } from './test-support/perf.js';", testFile),
      ).toEqual([]);
    });

    it('allows a *.test.ts file to import test-support dynamically', async () => {
      expect(
        await errorRules(
          "export async function f() { return import('./test-support/perf.js'); }",
          testFile,
        ),
      ).toEqual([]);
    });

    it('allows a test-support file to import Node built-ins and core source', async () => {
      expect(
        await errorRules(
          "import { performance } from 'node:perf_hooks';\nimport { tokenize } from '../lexer.js';",
          supportFile,
        ),
      ).toEqual([]);
    });

    it('allows test-support files to import each other', async () => {
      expect(
        await errorRules("import { extraCases } from './tricky-inputs.js';", supportFile),
      ).toEqual([]);
    });
  });

  describe('match boundaries', () => {
    it('allows a lookalike name in non-test core (exact folder name only)', async () => {
      expect(await errorRules("import { x } from './test-support-utils.js';", shipped)).toEqual([]);
      expect(
        await errorRules(
          "export async function f() { return import('./test-supportive.js'); }",
          shipped,
        ),
      ).toEqual([]);
    });

    it('still rejects a web import in a test-support file', async () => {
      expect(await errorRules("import { mount } from '@makepretty/web';", supportFile)).toContain(
        'no-restricted-imports',
      );
    });
  });
});
