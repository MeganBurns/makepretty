// CLAUDE.md §4: core never imports from web, and (outside its own *.test.ts files and the test-only
// src/test-support/ folder) never imports a
// Node built-in either, so it can later ship as an npm package, a CLI, a browser extension or a VS
// Code extension. Kept separate, like eslint.bans.js, so tests can prove the bans actually fire.
//
// Flat config doesn't merge a rule's options across two matching config objects — the last match
// wins outright — so the two file scopes below (all of packages/core/** vs. just its non-test *.ts
// source) can't each set `no-restricted-imports` independently without one silently discarding the
// other. `coreSrcImportOptions` is the union used for non-test source files; `webImportOptions` alone
// covers everything else under packages/core/** (including *.test.ts, which may use Node).
import { builtinModules } from 'node:module';

const webMessage = 'core must not import from web (CLAUDE.md §4).';
const nodeMessage =
  'packages/core/src must not import Node built-ins outside *.test.ts and src/test-support/ (CLAUDE.md §4).';

const webPattern = {
  group: ['@makepretty/web', '@makepretty/web/*', '**/web/**'],
  message: webMessage,
};

const bareBuiltins = builtinModules.filter(
  (name) => !name.startsWith('_') && !name.startsWith('node:'),
);
const nodeBuiltinPaths = bareBuiltins.map((name) => ({ name, message: nodeMessage }));
const nodeBuiltinPattern = { group: ['node:*', 'node:*/**'], message: nodeMessage };

export const webImportOptions = { patterns: [webPattern] };

export const coreSrcImportOptions = {
  paths: nodeBuiltinPaths,
  patterns: [webPattern, nodeBuiltinPattern],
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
