import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { buildInfo, securityMeta } from './build/html-plugins.ts';
import { NOTICES_FILE, OFFLINE_NOTICES_WHERE, thirdPartyNotices } from './build/notices.ts';
import { securityTxt } from './build/security-txt.ts';
import { siteHtml } from './build/site-html.ts';
// Read from core's source, not `@makepretty/core` (the package's `exports` map points only at
// `dist/index.js`). Vite must load this config file to run `vite preview`, so resolving the
// package import would require packages/core/dist to exist even just to serve an already-built
// packages/web/dist — this relative import needs only the source file, which is always present.
import { DICTIONARY_VERSION, STYLE_VERSION } from '../core/src/index.ts';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const pkg = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as { version: string };

// `vite build --mode offline` (via `npm run build:offline`) builds only the formatter, as one script
// and one stylesheet with every asset inlined, into dist-offline/.vite/; scripts/build-offline.ts then
// inlines those into dist-offline/makepretty.html with its own hash-based security policy (ADR 0015).
export default defineConfig(({ mode }) => {
  const offline = mode === 'offline';
  // CLAUDE.md §8: '/repo-name/' on github.io, '/' with a custom domain. Offline: relative, so
  // build-offline.ts can find the files next to the HTML.
  const base = offline ? './' : (process.env.BASE_PATH ?? '') + '/';
  return {
    root: here('.'),
    base,
    plugins: [
      siteHtml({ offline }),
      buildInfo({
        appVersion: pkg.version,
        styleVersion: STYLE_VERSION,
        dictionaryVersion: DICTIONARY_VERSION,
      }),
      // The offline file gets its own policy, with the hashes of its inlined scripts.
      ...(offline ? [] : [securityMeta(), securityTxt()]),
      // Licence notices (ADR 0015): published next to the site; inlined into the offline file.
      thirdPartyNotices({
        version: pkg.version,
        where: offline ? OFFLINE_NOTICES_WHERE : `${base}${NOTICES_FILE}`,
      }),
    ],
    build: {
      outDir: offline ? 'dist-offline/.vite' : 'dist',
      emptyOutDir: true,
      target: 'es2022',
      // The first versions with CSS light-dark(), all older than our two-year support window
      // (CLAUDE.md §14), so the theme colours ship as written.
      cssTarget: ['chrome123', 'firefox120', 'safari17.5'],
      // Every supported browser has native modulepreload; the polyfill would only add code.
      modulePreload: { polyfill: false },
      ...(offline && { assetsInlineLimit: Number.MAX_SAFE_INTEGER, cssCodeSplit: false }),
      rollupOptions: offline
        ? { input: { index: here('./index.html') }, output: { codeSplitting: false } }
        : {
            input: {
              index: here('./index.html'),
              about: here('./about.html'),
              privacy: here('./privacy.html'),
              'style-guide': here('./style-guide.html'),
              404: here('./404.html'),
            },
          },
    },
  };
});
