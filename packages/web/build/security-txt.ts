import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * The GitHub repo is named in exactly one place: the root package.json "repository" field.
 * security.txt is generated from it at build time; SECURITY.md is checked against it in tests.
 * Renaming the repo = change package.json + the SITE_URL repo variable + rename on GitHub.
 */
const ROOT_PACKAGE_JSON = fileURLToPath(new URL('../../../package.json', import.meta.url));
const TEMPLATE = fileURLToPath(new URL('./security.txt', import.meta.url));

export const SECURITY_TXT_PATH = '.well-known/security.txt';

/** Parses `https://github.com/<owner>/<repo>` out of a package.json "repository" value. */
export function parseRepoUrl(repository: unknown): string {
  const raw =
    typeof repository === 'string'
      ? repository
      : typeof repository === 'object' && repository !== null && 'url' in repository
        ? String(repository.url)
        : '';
  const match = /^(?:git\+)?https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(raw);
  if (!match) {
    throw new Error(
      `package.json "repository" must be a https://github.com/<owner>/<repo> URL, got: ${raw}`,
    );
  }
  return `https://github.com/${match[1]}/${match[2]}`;
}

export function rootPackageJson(): { repository?: unknown; homepage?: unknown } {
  return JSON.parse(readFileSync(ROOT_PACKAGE_JSON, 'utf8')) as {
    repository?: unknown;
    homepage?: unknown;
  };
}

export function repoUrl(): string {
  return parseRepoUrl(rootPackageJson().repository);
}

/** Drops `#` template notes and fills in the repo URL. Throws if a placeholder is left over. */
export function renderSecurityTxt(template: string, repo: string): string {
  const out =
    template
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'))
      .join('\n')
      .replaceAll('%REPO_URL%', repo) + '\n';
  if (out.includes('%')) throw new Error('security.txt: unreplaced placeholder');
  return out;
}

export function securityTxtContent(): string {
  return renderSecurityTxt(readFileSync(TEMPLATE, 'utf8'), repoUrl());
}

/** Emits /.well-known/security.txt into the build output. */
export function securityTxt(): Plugin {
  return {
    name: 'makepretty:security-txt',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: SECURITY_TXT_PATH, source: securityTxtContent() });
    },
  };
}
