// Licence notices that travel with every shipped copy (CLAUDE.md §3, ADR 0015): the site publishes
// THIRD_PARTY_NOTICES.txt and its scripts carry a banner pointing to it; the offline file carries
// the same text in an HTML comment. Generated at build time from the modules actually bundled and
// their packages' own LICENSE files; checked against package-lock.json's runtime packages.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

export const NOTICES_FILE = 'THIRD_PARTY_NOTICES.txt';

/** CLAUDE.md §3: permissive licences only. Anything else stops the build. */
const ALLOWED_LICENCES = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
]);
const LICENCE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

const root = fileURLToPath(new URL('../../..', import.meta.url));

export interface Notice {
  name: string;
  version: string;
  licence: string;
  text: string;
}

/** Reads a package directory: its package.json fields and its licence file's text, if any. */
export interface PackageReader {
  manifest(dir: string): { name?: unknown; version?: unknown; license?: unknown } | undefined;
  licenceText(dir: string): string | undefined;
}

export const diskReader: PackageReader = {
  manifest(dir) {
    const file = join(dir, 'package.json');
    return existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>)
      : undefined;
  },
  licenceText(dir) {
    const file = readdirSync(dir).find((f) => LICENCE_FILE.test(f));
    return file === undefined ? undefined : readFileSync(join(dir, file), 'utf8').trim();
  },
};

/**
 * The notice for the package in `dir`. Throws on a licence outside the allowlist or a package
 * without licence text: the build must not ship without them.
 */
export function readNotice(dir: string, reader = diskReader): Notice {
  const manifest = reader.manifest(dir);
  const name = typeof manifest?.name === 'string' ? manifest.name : dir;
  const version = typeof manifest?.version === 'string' ? manifest.version : '';
  const key = `${name}@${version}`;
  const licence = typeof manifest?.license === 'string' ? manifest.license.trim() : '';
  if (!ALLOWED_LICENCES.has(licence))
    throw new Error(`notices: ${key} is licensed "${licence}", not on the CLAUDE.md §3 allowlist`);
  const text = reader.licenceText(dir);
  if (!text) throw new Error(`notices: ${key} has no LICENSE file`);
  return { name, version, licence, text };
}

/**
 * One notice per bundled package: for each module under node_modules/, the nearest package.json
 * that has a name (packages may nest name-less ones, e.g. `{"type":"module"}`).
 */
export function collectNotices(moduleIds: Iterable<string>, reader = diskReader): Notice[] {
  const found = new Map<string, Notice>();
  const nm = `${sep}node_modules${sep}`;
  for (const id of moduleIds) {
    if (id.startsWith('\0') || !id.includes(nm)) continue;
    let dir = dirname(id);
    let manifest = reader.manifest(dir);
    while (typeof manifest?.name !== 'string' && dir.includes(nm)) {
      dir = dirname(dir);
      manifest = reader.manifest(dir);
    }
    if (typeof manifest?.name !== 'string') throw new Error(`notices: no package.json for ${id}`);
    if (found.has(dir)) continue;
    found.set(dir, readNotice(dir, reader));
  }
  return sortNotices([...found.values()]);
}

const sortNotices = (notices: Notice[]): Notice[] =>
  notices.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

export const noticesHeader = (version: string): string => `makepretty ${version} — licence notices`;
export const sectionTitle = (n: { name: string; version: string; licence: string }): string =>
  `==== ${n.name} ${n.version} (${n.licence}) ====`;

/** Plain text: a header and contents list, then makepretty's own licence, then each package's. */
export function renderNotices(version: string, ownLicence: string, notices: Notice[]): string {
  const list = notices.map((n) => `- ${n.name} ${n.version} (${n.licence})`);
  const sections = notices.map((n) => `${sectionTitle(n)}\n\n${n.text}\n`);
  return [
    noticesHeader(version),
    '',
    'makepretty is MIT licensed. It includes these packages, under their own licences:',
    ...list,
    '',
    '==== makepretty ====',
    '',
    `${ownLicence.trim()}\n`,
    ...sections,
  ].join('\n');
}

export interface RuntimePackage {
  /** `name@version` */
  key: string;
  dir: string;
}

/**
 * The runtime packages in package-lock.json (not dev, not our own workspaces). Every one gets a
 * notice, bundled or tree-shaken away: listing a few extra is harmless, missing one is not.
 */
export function runtimePackages(lockfile = join(root, 'package-lock.json')): RuntimePackage[] {
  const lock = JSON.parse(readFileSync(lockfile, 'utf8')) as {
    packages: Record<
      string,
      { version?: string; dev?: boolean; devOptional?: boolean; link?: boolean }
    >;
  };
  return Object.entries(lock.packages)
    .filter(([path, p]) => path.startsWith('node_modules/') && !p.dev && !p.devOptional && !p.link)
    .map(([path, p]) => ({
      key: `${path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)}@${p.version}`,
      dir: join(dirname(lockfile), path),
    }))
    .filter((p) => !p.key.startsWith('@makepretty/'))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
}

/**
 * The notices for a build: every runtime package's. Throws if the bundle holds a package that isn't
 * a runtime dependency (a dev dependency leaking into shipped code).
 */
export function buildNotices(moduleIds: Iterable<string>, runtime = runtimePackages()): Notice[] {
  const keys = new Set(runtime.map((p) => p.key));
  for (const n of collectNotices(moduleIds))
    if (!keys.has(`${n.name}@${n.version}`))
      throw new Error(`notices: bundled ${n.name}@${n.version} is not a runtime dependency`);
  return sortNotices(runtime.map((p) => readNotice(p.dir)));
}

/** Problems with a notices text: wrong header, or a runtime package without its section and text. */
export function noticesProblems(
  text: string,
  version: string,
  packages: readonly string[] = runtimePackages().map((p) => p.key),
): string[] {
  const problems: string[] = [];
  if (!text.startsWith(`${noticesHeader(version)}\n`))
    problems.push(`notices don't start with "${noticesHeader(version)}"`);
  if (!text.includes('==== makepretty ====\n\nMIT License'))
    problems.push("notices lack makepretty's own licence");
  for (const key of packages) {
    const at = key.lastIndexOf('@');
    const head = `==== ${key.slice(0, at)} ${key.slice(at + 1)} (`;
    const start = text.indexOf(head);
    // The section runs to the next heading; it must hold a copyright line and the licence grant.
    const body = start === -1 ? '' : text.slice(start + head.length).split('\n==== ')[0]!;
    if (!/Copyright/i.test(body) || !/permission|permitted|licensed under/i.test(body))
      problems.push(`notices lack ${key} (section with its copyright and licence text)`);
  }
  return problems;
}

/** Where the offline file's banner points: its own notices comment. */
export const OFFLINE_NOTICES_WHERE = 'the comment at the top of this file';

/** The comment every bundled script starts with. */
export const bannerFor = (where: string): string =>
  `/*! makepretty — licences of bundled code: ${where} */`;

/**
 * Emits THIRD_PARTY_NOTICES.txt and starts every script with a banner pointing to it.
 */
export function thirdPartyNotices({ version, where }: { version: string; where: string }): Plugin {
  const banner = bannerFor(where);
  return {
    name: 'makepretty:third-party-notices',
    apply: 'build',
    // Rolldown adds postBanner after minifying, which drops banner-hook comments.
    outputOptions: (options) => ({ ...options, postBanner: banner }),
    generateBundle(_, bundle) {
      const ids = Object.values(bundle).flatMap((c) => (c.type === 'chunk' ? c.moduleIds : []));
      const own = readFileSync(join(root, 'LICENSE'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: NOTICES_FILE,
        source: renderNotices(version, own, buildNotices(ids)),
      });
    },
  };
}
