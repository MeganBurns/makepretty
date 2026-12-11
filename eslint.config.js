import js from '@eslint/js';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import tseslint from 'typescript-eslint';
import { banRules } from './eslint.bans.js';
import {
  coreSrcDynamicImportBan,
  coreSrcImportOptions,
  coreSrcNonTestFiles,
  coreSrcNonTestIgnores,
  coreSrcTestSupportDynamicImportBan,
  webImportOptions,
} from './eslint.core-bans.js';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-offline/**',
      '.tsbuild/**',
      '**/node_modules/**',
      'docs/later/**',
      // Compiled from packages/core/data/commands.yaml by `npm run generate` — never hand-edited.
      'packages/core/src/generated/**',
    ],
  },
  js.configs.recommended,
  noUnsanitized.configs.recommended,
  { rules: banRules },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // Tooling scripts and configs run in Node.
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      globals: { console: 'readonly', process: 'readonly', URL: 'readonly' },
    },
  },
  {
    // CLAUDE.md §4: core never imports from web, the DOM, or any browser global.
    files: ['packages/core/**'],
    rules: {
      'no-restricted-imports': ['error', webImportOptions],
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'self',
          'globalThis',
          'document',
          'navigator',
          'location',
          'history',
          'localStorage',
          'sessionStorage',
          'indexedDB',
          'fetch',
          'XMLHttpRequest',
          'WebSocket',
          'Worker',
          'crypto',
          'performance',
          'process',
          'require',
          'Buffer',
        ].map((name) => ({
          name,
          message: 'core is pure TS: no browser or Node globals (CLAUDE.md §4).',
        })),
      ],
    },
  },
  {
    // CLAUDE.md §4: core's own non-test source stays Node-free too (its tests may use Node, e.g.
    // FUZZ_RUNS). Restates the web-import ban above alongside the Node ban: flat config doesn't merge
    // a rule's options across matching blocks, so this file scope needs the union, not just the delta.
    // Same reason `no-restricted-syntax` here is the global banRules entries (Function
    // constructor, string-form timers) plus the dynamic-import ban, not just the ban alone — this
    // block's `files`/`ignores` match last, so an unqualified value would silently replace, not add
    // to, the `{ rules: banRules }` block applied earlier for every file.
    // Non-test = not *.test.ts and not test-support/ (test-only, excluded from the core build and
    // coverage). Shipped source may never import test-support: see eslint.core-bans.js.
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
);
