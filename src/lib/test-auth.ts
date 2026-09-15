/**
 * Gate for the E2E auth bypass (/api/auth/test-signin, /api/auth/test-cleanup).
 *
 * Two independent conditions must hold, so a single misconfigured variable
 * on a production deployment cannot open the bypass:
 *   1. ALLOW_TEST_AUTH=true (opt-in, set by playwright.config.ts and ci.yml)
 *   2. DATABASE_URL points at the E2E database — the one docker-compose.yml
 *      and the CI service container create. The check is on the database
 *      name (URL path segment), not on a substring anywhere in the URL, so
 *      a host or user containing "mise_test" does not pass.
 *
 * `NODE_ENV !== "production"` is deliberately not used: CI runs the E2E
 * suite against the production build (`npm start`).
 */
export const E2E_DATABASE_NAME = "mise_test";

/** Database name from a Postgres URL, or null if the URL is missing or has no path. */
export function databaseNameFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  const name = pathname.replace(/^\/+/, "");
  if (!name) return null;
  try {
    return decodeURIComponent(name);
  } catch {
    return null;
  }
}

type GateEnv = { ALLOW_TEST_AUTH?: string; DATABASE_URL?: string };

export function isTestAuthAllowed(env: GateEnv = process.env as GateEnv): boolean {
  if (env.ALLOW_TEST_AUTH !== "true") return false;
  return databaseNameFromUrl(env.DATABASE_URL) === E2E_DATABASE_NAME;
}
