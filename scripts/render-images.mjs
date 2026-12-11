// Renders packages/web/art/*.svg to the PNGs in packages/web/public/, using the Chromium that
// Playwright already installs. Run by hand after editing the art, then commit the results:
//   node scripts/render-images.mjs
import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const web = (path) => fileURLToPath(new URL(`../packages/web/${path}`, import.meta.url));

const IMAGES = [
  ['icon.svg', 'favicon-32.png', 32, 32],
  ['icon.svg', 'icon-192.png', 192, 192],
  ['icon.svg', 'icon-512.png', 512, 512],
  ['icon-full.svg', 'icon-maskable-512.png', 512, 512],
  ['icon-full.svg', 'apple-touch-icon.png', 180, 180],
  ['og.svg', 'og.png', 1200, 630],
];

const browser = await chromium.launch();
for (const [source, target, width, height] of IMAGES) {
  const page = await browser.newPage({ viewport: { width, height } });
  const svg = readFileSync(web(`art/${source}`), 'utf8');
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`,
  );
  await page.screenshot({ path: web(`public/${target}`), omitBackground: true });
  await page.close();
}
await browser.close();
copyFileSync(web('art/icon.svg'), web('public/favicon.svg'));
