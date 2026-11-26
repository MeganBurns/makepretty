// Playwright for the e2e suite (CLAUDE.md §11). Runs against `vite preview` of the EXISTING
// packages/web/dist (build first), never the dev server. CI runs `--project=chromium` only.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env.CI;
const PORT = 4173;
const base = (process.env.BASE_PATH ?? '') + '/';
const baseURL = `http://127.0.0.1:${PORT}${base}`;

if (!existsSync(fileURLToPath(new URL('./packages/web/dist/index.html', import.meta.url)))) {
  throw new Error('packages/web/dist is missing: run `npm run build` before `npm run test:e2e`.');
}

export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'smoke/**',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    // vite.config.ts reads BASE_PATH, so preview serves dist under the same base it was built with.
    command: `npm run preview -w @spl-formatter/web -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: baseURL,
    reuseExistingServer: !CI,
    timeout: 30_000,
  },
});
