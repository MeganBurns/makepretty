// Live smoke test against SMOKE_URL (CLAUDE.md §11). No web server: the site is already deployed.
// Each test retries its checks for up to 2 minutes itself (expect.toPass) to allow for CDN delay.
import { defineConfig, devices } from '@playwright/test';

const raw = process.env.SMOKE_URL;
if (!raw) throw new Error('SMOKE_URL is not set (e.g. SMOKE_URL=https://example.github.io/repo/).');
const baseURL = raw.endsWith('/') ? raw : `${raw}/`;

export default defineConfig({
  testDir: 'e2e/smoke',
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 150_000,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
