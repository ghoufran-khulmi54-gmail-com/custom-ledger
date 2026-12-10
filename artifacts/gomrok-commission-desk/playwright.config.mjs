import { defineConfig } from '@playwright/test';

const port = 5198;

export default defineConfig({
  testDir: './tests/browser',
  outputDir: '../../generated-artifacts/gomrok-commission-browser-tests',
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  timeout: 45_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: 'chromium',
    launchOptions: {
      executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    },
  },
  webServer: {
    command: 'pnpm exec vite --config vite.config.ts --host 0.0.0.0',
    cwd: '.',
    url: `http://127.0.0.1:${port}/`,
    env: { PORT: String(port), BASE_PATH: '/' },
    reuseExistingServer: !process.env.CI,
    timeout: 45_000,
  },
});
