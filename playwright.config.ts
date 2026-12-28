import { defineConfig, devices } from "@playwright/test";
import { config as loadDotenv } from "dotenv";

// Load test DB URL from .env.test.local so the dev server uses the Railway test DB.
// An explicit TEST_DATABASE_URL in the environment wins over the file — that is how
// CI (and any throwaway local Postgres) points the server at its own database.
const testEnv = loadDotenv({ path: ".env.test.local", processEnv: {} });
const testDbUrl = (process.env.TEST_DATABASE_URL ?? testEnv.parsed?.TEST_DATABASE_URL) as string | undefined;

// Parallel local runs (several worktrees) need their own port: set E2E_PORT.
// CI keeps the default.
const port = process.env.E2E_PORT ?? "3000";
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    locale: "de-DE",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    // CI runs the production build: `next dev` compiles each route on first hit,
    // which turns cold-start latency into flaky timeouts. `npm start` also applies
    // pending migrations before serving.
    command: process.env.CI ? "npm run start" : "npm run dev",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ALLOW_TEST_AUTH: "true",
      NEXTAUTH_URL: baseURL,
      // Both `next dev` and `next start` read PORT.
      PORT: port,
      // Not a secret: a placeholder Resend rejects with 401, so an E2E run never
      // sends real mail, even with a real key in .env.local. A value set here
      // wins over .env* files. The invite and OTP mail paths are best effort.
      RESEND_API_KEY: "e2e-no-mail",
      // Same for Anthropic: the server's own AI calls (nutrition estimate,
      // ingredient normalisation) fail with 401 instead of billing a real key
      // from .env.local. Those paths are best effort; page.route() cannot see them.
      ANTHROPIC_API_KEY: "e2e-no-ai",
      // A shell can carry its own ANTHROPIC_BASE_URL (a Claude session does).
      // This dead local address keeps the calls from leaving the machine; fetch
      // refuses port 9 without opening a connection (#409).
      ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
      ...(testDbUrl ? { DATABASE_URL: testDbUrl } : {}),
    },
  },
});
