import { fileURLToPath } from 'node:url';

import { defineConfig } from '@playwright/test';

const chromium = process.env.CRUMB_CHROMIUM;
const workspace = fileURLToPath(new URL('../../..', import.meta.url));

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4321',
    trace: 'on-first-retry',
    launchOptions: {
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
      ...(chromium ? { executablePath: chromium } : {}),
    },
  },
  projects: [
    {
      name: 'mobile',
      use: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      use: {
        viewport: { width: 1280, height: 720 },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm exec vite --config packages/player/e2e/vite.config.ts',
      cwd: workspace,
      url: 'http://127.0.0.1:4321',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @crumb/example-lighthouse-js dev',
      cwd: workspace,
      url: 'http://127.0.0.1:4322',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
