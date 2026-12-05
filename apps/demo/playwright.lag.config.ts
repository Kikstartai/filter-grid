import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.LAG_PORT ?? 3057);

// One worker and one test: nothing else may run while key presses are timed.
export default defineConfig({
  testDir: "./lag",
  globalTeardown: "./lag/format-reports.ts",
  workers: 1,
  reporter: "line",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
  },
  webServer: {
    command: `bun x next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
