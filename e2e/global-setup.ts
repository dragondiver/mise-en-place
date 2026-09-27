/**
 * Vor jedem E2E-Lauf den globalen Zaehler der OAuth-Client-Registrierung
 * leeren (issue #102).
 *
 * /api/oauth/register erlaubt hoechstens 10 Registrierungen pro Stunde fuer
 * alle Aufrufer zusammen, und oauth-consent.spec.ts registriert pro Lauf 4
 * Clients. In einer lokalen Datenbank, die zwischen den Laeufen erhalten
 * bleibt, scheiterte sonst der dritte Lauf innerhalb einer Stunde mit 429.
 *
 * Bewusst hier und nicht in /api/auth/test-cleanup: das rufen auch die
 * parallel laufenden Integrationstests auf, und mcp.integration.test.ts
 * zaehlt genau diese Zeilen.
 */
import type { FullConfig } from "@playwright/test";
import { Client } from "pg";
import { REGISTER_LIMIT_ACTION, REGISTER_LIMIT_KEY } from "../src/lib/oauth/config";
import { isTestAuthAllowed } from "../src/lib/test-auth";

export default async function globalSetup(config: FullConfig) {
  const serverEnv = config.webServer?.env ?? {};
  const env = {
    ALLOW_TEST_AUTH: serverEnv.ALLOW_TEST_AUTH,
    DATABASE_URL: serverEnv.DATABASE_URL ?? process.env.DATABASE_URL,
  };

  // Dieselbe Sperre wie fuer test-signin/test-cleanup: nie ausserhalb der
  // Wegwerf-Datenbank mise_test schreiben.
  if (!isTestAuthAllowed(env)) {
    console.warn(
      "[e2e global-setup] Keine Datenbank mise_test: OAuth-Registrierungszaehler nicht zurueckgesetzt.",
    );
    return;
  }

  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('DELETE FROM "RateLimitLog" WHERE "userId" = $1 AND "action" = $2', [
      REGISTER_LIMIT_KEY,
      REGISTER_LIMIT_ACTION,
    ]);
  } finally {
    await client.end();
  }
}
