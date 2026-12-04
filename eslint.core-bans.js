// CLAUDE.md §4: core never imports from web, and its shipped (non-test) source never imports a Node
// built-in either, so it can later ship as an npm package, a CLI, a browser extension or a VS Code
// extension. Kept separate, like eslint.bans.js, so tests can prove the bans actually fire.
//
// "Non-test" means everything under packages/core/src except *.test.ts and the test-only
// src/test-support/ folder (shared test corpus + perf harness, which may use Node). That exemption is
// only safe because shipped source may never import test-support: `testSupportPattern` and
// `coreSrcTestSupportDynamicImportBan` below enforce it (docs/adr/0008-parser-tree.md).
//
// Flat config doesn't merge a rule's options across two matching config objects — the last match
// wins outright — so the two file scopes below (all of packages/core/** vs. just its non-test *.ts
// source) can't each set `no-restricted-imports` independently without one silently discarding the
// other. `coreSrcImportOptions` is the union used for non-test source files; `webImportOptions` alone
// covers everything else under packages/core/** (including *.test.ts and test-support, which may use
// Node). The non-test scope itself (`coreSrcNonTestFiles`/`coreSrcNonTestIgnores`) is exported so
// eslint.config.js and tests/core-node-import-ban.test.mjs use the exact same globs.
import { builtinModules } from 'node:module';

const webMessage = 'core must not import from web (CLAUDE.md §4).';
const nodeMessage =
  'packages/core/src must not import Node built-ins outside *.test.ts and src/test-support/ (CLAUDE.md §4).';
const testSupportMessage =
  'packages/core/src/test-support/ is test-only: import it only from *.test.ts or test-support itself (CLAUDE.md §4).';

export const coreSrcNonTestFiles = ['packages/core/src/**/*.ts'];
export const coreSrcNonTestIgnores = [
  'packages/core/src/**/*.test.ts',
  'packages/core/src/test-support/**',
];

const webPattern = {
  group: ['@makepretty/web', '@makepretty/web/*', '**/web/**'],
  message: webMessage,
};

const bareBuiltins = builtinModules.filter(
  (name) => !name.startsWith('_') && !name.startsWith('node:'),
);
const nodeBuiltinPaths = bareBuiltins.map((name) => ({ name, message: nodeMessage }));
const nodeBuiltinPattern = { group: ['node:*', 'node:*/**'], message: nodeMessage };
// Matches the folder by exact name at any relative depth ('./test-support', '../test-support/x.js'),
// but not a lookalike such as './test-support-utils.js'.
const testSupportPattern = {
  group: ['**/test-support', '**/test-support/**'],
  message: testSupportMessage,
};

export const webImportOptions = { patterns: [webPattern] };

export const coreSrcImportOptions = {
  paths: nodeBuiltinPaths,
  patterns: [webPattern, nodeBuiltinPattern, testSupportPattern],
};

// `no-restricted-imports` only inspects static `import`/`export...from` declarations, not a
// dynamic `import()` call — so `await import('node:fs')` in packages/core/src would otherwise
// reach a Node built-in without tripping the ban above. Closes that gap via `no-restricted-syntax`
// (same mechanism already used in eslint.bans.js for the Function-constructor/string-timer bans).
// Some builtin module names (e.g. "fs/promises") already contain a "/"; esquery's attribute-value
// regex parser treats an unescaped "/" as the regex's closing delimiter, so the alternation below
// uses de-duplicated base names only and relies on the trailing optional "/subpath" group to match
// those forms instead of embedding (and having to escape) a literal "/" in the alternation itself.
const bareBuiltinAlternation = [...new Set(bareBuiltins.map((name) => name.split('/')[0]))].join(
  '|',
);
export const coreSrcDynamicImportBan = {
  selector: `ImportExpression[source.type='Literal'][source.value=/^(?:node:)?(?:${bareBuiltinAlternation})(?:\\/.*)?$/]`,
  message: nodeMessage,
};

// Same gap as above for test-support: `no-restricted-imports` doesn't see `import('./test-support/…')`.
// `\x2F` is "/" — escaped because esquery ends the regex at a bare "/" (see the comment above).
export const coreSrcTestSupportDynamicImportBan = {
  selector:
    "ImportExpression[source.type='Literal'][source.value=/(?:^|\\x2F)test-support(?:\\x2F|$)/]",
  message: testSupportMessage,
};
