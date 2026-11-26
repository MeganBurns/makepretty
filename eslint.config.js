import js from '@eslint/js';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import tseslint from 'typescript-eslint';
import { banRules } from './eslint.bans.js';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-offline/**',
      '.tsbuild/**',
      '**/node_modules/**',
      'docs/later/**',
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
    rules: {
      '@typescript-eslint/no-implied-eval': 'error',
    },
  },
  {
    // Tooling scripts and configs run in Node.
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      globals: { console: 'readonly', process: 'readonly' },
    },
  },
  {
    // CLAUDE.md §4: core never imports from web, the DOM, or any browser global.
    files: ['packages/core/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@spl-formatter/web', '@spl-formatter/web/*', '**/web/**'],
              message: 'core must not import from web.',
            },
          ],
        },
      ],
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
);
