import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  expect: { timeout: 15_000 },
  use: {
    baseURL: process.env.TEST_BASE_URL || "http://localhost:3100",
    ...devices["Desktop Chrome"],
    actionTimeout: 20_000,
    channel: process.env.TEST_BROWSER_CHANNEL || undefined,
  },
  webServer: process.env.TEST_BASE_URL ? undefined : {
    command: "npm run dev -- --port 3100",
    url: "http://localhost:3100",
    reuseExistingServer: !process.env.CI,
  },
});
