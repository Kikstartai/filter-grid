import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.BROWSER_PORT ?? 3070);

export default defineConfig({
  testDir: "./browser",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // A Claude Code cloud VM sets this to its own Chrome; elsewhere Playwright uses the browser it installed.
    launchOptions: { executablePath: process.env.CHROME_PATH },
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1400, height: 900 },
      },
      testIgnore: "phone.spec.ts",
    },
    {
      name: "phone",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
      testMatch: "phone.spec.ts",
    },
  ],
  webServer: {
    command: "bun browser/server.ts",
    env: { BROWSER_PORT: String(PORT) },
    port: PORT,
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
