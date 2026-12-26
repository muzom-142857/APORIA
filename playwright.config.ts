import { defineConfig } from "@playwright/test";
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4187";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 8000 },
  retries: 0,
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "node apps/server/test/browser-fixture.ts",
        url: "http://127.0.0.1:4187/health",
        reuseExistingServer: false,
      },
  use: {
    actionTimeout: 9000,
    baseURL,
    browserName: "chromium",
    locale: "ko-KR",
    viewport: { width: 1280, height: 900 },
    screenshot: "only-on-failure",
  },
});
