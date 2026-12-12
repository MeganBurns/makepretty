// Build outputs are ignored by git, Prettier and ESLint, asked of the tools themselves. `verify` lints
// before `ci:check` builds, so an output left over from an earlier build (e.g. dist-offline/ after
// `npm run build:offline`) would otherwise fail local lint or turn up as untracked work.
import { execFileSync } from 'node:child_process';
import { ESLint } from 'eslint';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';

const OUTPUTS = {
  'packages/web/dist/': 'packages/web/dist/index.html',
  'packages/web/dist-offline/': 'packages/web/dist-offline/makepretty.html',
};

const eslint = new ESLint(); // the repo's own eslint.config.js

describe.each(Object.entries(OUTPUTS))('%s', (dir, file) => {
  it('is ignored by git', () => {
    // check-ignore exits 0 if ignored, 1 if not (which throws).
    expect(() => execFileSync('git', ['check-ignore', '-q', file])).not.toThrow();
  });

  it('is ignored by Prettier', async () => {
    const { ignored } = await prettier.getFileInfo(file, { ignorePath: '.prettierignore' });
    expect(ignored).toBe(true);
  });

  it('is ignored by ESLint', async () => {
    // A .js path: ESLint calls any file no config matches (such as .html) ignored, which proves nothing.
    expect(await eslint.isPathIgnored(`${dir}assets/index.js`)).toBe(true);
  });

  it('a .js file outside it is linted (the check above can fail)', async () => {
    expect(await eslint.isPathIgnored(`${dir.replace(/\/$/, '-not-output/')}index.js`)).toBe(false);
  });
});
