// CI runs Playwright inside Microsoft's Playwright container image (ADR 0009). The image's
// preinstalled browsers only work with the matching @playwright/test version, and Dependabot
// can't bump the image in the same PR as the npm package, so this test keeps them in step:
// every image reference must use @playwright/test's exact version and be pinned by digest.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const WORKFLOWS = ['.github/workflows/ci.yml', '.github/workflows/deploy.yml'];
const IMAGE_REF = /mcr\.microsoft\.com\/playwright:(\S+)/g;
const PINNED = /^v(\d+\.\d+\.\d+)-noble@sha256:[0-9a-f]{64}$/;

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const wanted = pkg.devDependencies['@playwright/test'];

const howToFix = (version) =>
  `Set the image to mcr.microsoft.com/playwright:v${version}-noble@sha256:<digest>. Get the digest with:\n` +
  `curl -sI -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' ` +
  `https://mcr.microsoft.com/v2/playwright/manifests/v${version}-noble | grep -i docker-content-digest`;

describe('Playwright container image', () => {
  it('@playwright/test is pinned to an exact version', () => {
    expect(wanted).toMatch(/^\d+\.\d+\.\d+$/);
  });

  for (const file of WORKFLOWS) {
    it(`${file} uses the @playwright/test version, pinned by digest`, () => {
      const refs = [...readFileSync(join(ROOT, file), 'utf8').matchAll(IMAGE_REF)].map((m) => m[1]);
      expect(refs.length, `${file} has no Playwright container image`).toBeGreaterThan(0);
      for (const ref of refs) {
        const m = PINNED.exec(ref);
        expect(m, `${file}: "${ref}" is not pinned by digest. ${howToFix(wanted)}`).not.toBeNull();
        expect(
          m?.[1],
          `${file}: image is ${ref} but @playwright/test is ${wanted}. ${howToFix(wanted)}`,
        ).toBe(wanted);
      }
    });
  }
});
