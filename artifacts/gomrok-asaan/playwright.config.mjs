import {defineConfig} from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  outputDir: "../../generated-artifacts/gomrok-design-checks",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  timeout: 25000,
  use: {
    baseURL: process.env.GOMROK_PREVIEW_URL || (process.env.REPLIT_DEV_DOMAIN
      ? `https://${process.env.REPLIT_DEV_DOMAIN}/gomrok-asaan/`
      : "http://127.0.0.1:80/gomrok-asaan/"),
    viewport: {width:1366,height:900},
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
        ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}),
      args:["--no-sandbox","--disable-dev-shm-usage"],
    },
  },
});
