// The dev container must not float (security review 2026-12 #7): its base image is pinned by
// digest, and its Node.js version is exactly .nvmrc's, the version CI uses. npm's version and hash
// come from package.json "packageManager", checked by scripts/setup-npm.sh; this checks its format.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

/** devcontainer.json is JSONC: drop whole-line // comments (no value in it contains "//" at a line start). */
const config = JSON.parse(
  read('.devcontainer/devcontainer.json')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n'),
);

describe('dev container', () => {
  it('pins the base image by digest', () => {
    expect(config.image).toMatch(/^[\w./-]+(:[\w.-]+)?@sha256:[0-9a-f]{64}$/);
  });

  it('installs exactly the Node.js version in .nvmrc', () => {
    const nvmrc = read('.nvmrc').trim();
    expect(nvmrc).toMatch(/^\d+\.\d+\.\d+$/);
    expect(config.features['ghcr.io/devcontainers/features/node:1'].version).toBe(nvmrc);
  });

  it('installs npm through scripts/setup-npm.sh, which checks the hash in packageManager', () => {
    expect(config.postCreateCommand).toMatch(/^bash scripts\/setup-npm\.sh && npm ci\b/);
    const { packageManager } = JSON.parse(read('package.json'));
    expect(packageManager).toMatch(/^npm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/);
  });
});
