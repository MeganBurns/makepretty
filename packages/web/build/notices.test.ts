import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  bannerFor,
  buildNotices,
  collectNotices,
  noticesProblems,
  renderNotices,
  runtimePackages,
  type PackageReader,
} from './notices.ts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const nm = (...parts: string[]): string => join(ROOT, 'node_modules', ...parts);
const OWN = readFileSync(join(ROOT, 'LICENSE'), 'utf8');

/** Fake packages: dir → package.json fields and licence text. */
const fakeReader = (
  pkgs: Record<string, { name?: string; version?: string; license?: string; text?: string }>,
): PackageReader => ({
  manifest: (dir) => pkgs[dir],
  licenceText: (dir) => pkgs[dir]?.text,
});

describe('runtimePackages', () => {
  it('lists exactly the runtime packages in package-lock.json (CLAUDE.md §6a)', () => {
    expect(runtimePackages().map((p) => p.key.replace(/@[^@]*$/, ''))).toEqual([
      '@codemirror/commands',
      '@codemirror/language',
      '@codemirror/state',
      '@codemirror/streamparser',
      '@codemirror/view',
      '@lezer/common',
      '@lezer/highlight',
      '@lezer/lr',
      '@marijn/find-cluster-break',
      'crelt',
      'style-mod',
      'w3c-keyname',
    ]);
  });
});

describe('collectNotices', () => {
  it('finds the package of each bundled module, skipping our own code and virtual modules', () => {
    const ids = [
      nm('@codemirror', 'view', 'dist', 'index.js'),
      nm('@codemirror', 'view', 'dist', 'index.js'),
      nm('style-mod', 'src', 'style-mod.js'),
      join(ROOT, 'packages', 'core', 'dist', 'index.js'),
      '\0vite/preload-helper',
    ];
    const notices = collectNotices(ids);
    expect(notices.map((n) => `${n.name} ${n.licence}`)).toEqual([
      '@codemirror/view MIT',
      'style-mod MIT',
    ]);
    expect(notices[0]!.text).toMatch(/^MIT License\n\nCopyright/);
  });

  it('walks up past name-less package.json files', () => {
    const reader = fakeReader({
      '/x/node_modules/a/dist': {},
      '/x/node_modules/a': { name: 'a', version: '1.0.0', license: 'ISC', text: 'Copyright a' },
    });
    expect(collectNotices(['/x/node_modules/a/dist/index.js'], reader)).toEqual([
      { name: 'a', version: '1.0.0', licence: 'ISC', text: 'Copyright a' },
    ]);
  });

  it('refuses a licence off the CLAUDE.md §3 allowlist, and a package without licence text', () => {
    const gpl = fakeReader({
      '/x/node_modules/g': { name: 'g', version: '1', license: 'GPL-3.0', text: 'x' },
    });
    expect(() => collectNotices(['/x/node_modules/g/i.js'], gpl)).toThrow(/GPL-3\.0.*allowlist/);
    const bare = fakeReader({ '/x/node_modules/b': { name: 'b', version: '1', license: 'MIT' } });
    expect(() => collectNotices(['/x/node_modules/b/i.js'], bare)).toThrow(/no LICENSE file/);
  });
});

describe('buildNotices', () => {
  it('covers every runtime package, bundled or tree-shaken away', () => {
    const notices = buildNotices([nm('crelt', 'index.js')]);
    expect(notices.map((n) => `${n.name}@${n.version}`)).toEqual(
      runtimePackages().map((p) => p.key),
    );
  });

  it('refuses a bundle that contains a dev dependency', () => {
    expect(() => buildNotices([nm('fast-check', 'lib', 'fast-check.js')])).toThrow(
      /fast-check@.* is not a runtime dependency/,
    );
  });
});

describe('renderNotices and noticesProblems', () => {
  const text = renderNotices('1.2.3', OWN, buildNotices([]));

  it('has a header, a contents list, our licence, then a section per package', () => {
    expect(text).toMatch(/^makepretty 1\.2\.3 — licence notices\n\n/);
    expect(text).toContain('- @codemirror/view ');
    expect(text).toContain('==== makepretty ====\n\nMIT License');
    expect(text).toMatch(/==== crelt \S+ \(MIT\) ====\n\nCopyright/);
  });

  it('passes the real notices, and catches a wrong version or a missing package', () => {
    expect(noticesProblems(text, '1.2.3')).toEqual([]);
    expect(noticesProblems(text, '9.9.9').join('\n')).toMatch(/don't start with/);
    const cut = text.replace(/==== crelt [\s\S]*?(?=====)/, '');
    expect(noticesProblems(cut, '1.2.3').join('\n')).toMatch(/lack crelt@/);
  });

  it('banner is a legal comment the minifier would keep', () => {
    expect(bannerFor('/x.txt')).toMatch(/^\/\*! .* \/x\.txt \*\/$/);
  });
});
