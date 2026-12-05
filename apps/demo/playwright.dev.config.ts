import { existsSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const PORT = Number(process.env.E2E_DEV_PORT ?? 3041);

// Next allows one `next dev` per project, so point E2E_DEV_PORT at a dev server already running here.
export default defineConfig({
  testDir: "./e2e-dev",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1500, height: 900 },
    baseURL: `http://localhost:${PORT}`,
  },
  webServer: {
    command: `bun x next dev -p ${PORT}`,
    port: PORT,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
