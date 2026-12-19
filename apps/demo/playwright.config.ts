import { existsSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const PORT = Number(process.env.E2E_PORT ?? 3040);

const browser = {
  ...devices["Desktop Chrome"],
  viewport: { width: 1500, height: 900 },
};

const phone = {
  ...devices["Desktop Chrome"],
  viewport: { width: 375, height: 812 },
  hasTouch: true,
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Every worker queries the one demo database through the server's connection pools (`POOL_MAX` in src/lib/db/pool.ts), so keep this low.
  workers: 4,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "read",
      use: browser,
      testIgnore: ["board.spec.ts", "mobile.spec.ts"],
    },
    // Board moves write to the database, so they run once every read-only check has finished.
    {
      name: "board",
      use: browser,
      testMatch: "board.spec.ts",
      dependencies: ["read"],
    },
    { name: "mobile", use: phone, testMatch: "mobile.spec.ts" },
  ],
  webServer: {
    command: `bun x next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
