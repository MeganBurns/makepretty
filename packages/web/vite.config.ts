import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { buildInfo, securityMeta } from './build/html-plugins.ts';
import { securityTxt } from './build/security-txt.ts';
// Read from core's source, not `@spl-formatter/core` (the package's `exports` map points only at
// `dist/index.js`). Vite must load this config file to run `vite preview`, so resolving the
// package import would require packages/core/dist to exist even just to serve an already-built
// packages/web/dist — this relative import needs only the source file, which is always present.
import { STYLE_VERSION } from '../core/src/index.ts';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const pkg = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as { version: string };

export default defineConfig({
  root: here('.'),
  // CLAUDE.md §8: '/repo-name/' on github.io, '/' with a custom domain.
  base: (process.env.BASE_PATH ?? '') + '/',
  plugins: [
    buildInfo({ appVersion: pkg.version, styleVersion: STYLE_VERSION }),
    securityMeta(),
    securityTxt(),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    // Every supported browser has native modulepreload; the polyfill would only add code.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        index: here('./index.html'),
        404: here('./404.html'),
      },
    },
  },
});
