import { defineConfig, devices } from "@playwright/test";
import { config as loadDotenv } from "dotenv";

// Load test DB URL from .env.test.local so the dev server uses the Railway test DB
const testEnv = loadDotenv({ path: ".env.test.local", processEnv: {} });
const testDbUrl = (testEnv.parsed?.TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL) as string | undefined;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
    locale: "de-DE",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      ALLOW_TEST_AUTH: "true",
      NEXTAUTH_URL: "http://localhost:3000",
      ...(testDbUrl ? { DATABASE_URL: testDbUrl } : {}),
    },
  },
});
