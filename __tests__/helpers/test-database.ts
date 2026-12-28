import { databaseNameFromUrl, E2E_DATABASE_NAME } from "../../src/lib/test-auth";

/**
 * Bricht ab, wenn die Integrationstests auf eine andere Datenbank als `mise_test`
 * zeigen würden. Sie legen Daten an und räumen sie wieder weg; gegen eine echte
 * Datenbank soll das nie laufen. Geprüft werden Name und Host: Die Instanz muss
 * lokal sein (auch ein `?host=` in der URL, das pg dem Host vorzieht).
 * Gelesen werden nur Name und Host, nie Zugangsdaten.
 */
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

export function assertTestDatabase(url: string | undefined): void {
  const name = databaseNameFromUrl(url);

  let host = "(unbekannt)";
  let isLocal = false;
  try {
    if (url) {
      const parsed = new URL(url);
      const override = parsed.searchParams.get("host");
      host = override ?? parsed.host;
      isLocal = LOCAL_HOSTS.includes(override ?? parsed.hostname.replace(/^\[|\]$/g, ""));
    }
  } catch {
    /* URL nicht lesbar, Host bleibt unbekannt */
  }
  if (name === E2E_DATABASE_NAME && isLocal) return;
  throw new Error(
    `Integrationstests abgebrochen, bevor etwas geschrieben wurde: Die Zieldatenbank heißt "${name ?? "(keine)"}" (Host ${host}), erwartet wird "${E2E_DATABASE_NAME}" auf localhost. ` +
      `TEST_DATABASE_URL auf eine Wegwerf-Datenbank namens ${E2E_DATABASE_NAME} setzen (siehe AGENTS.md, "Running against a local database"). ` +
      `Ohne TEST_DATABASE_URL gilt die DATABASE_URL aus .env, und die darf hier nicht benutzt werden.`
  );
}
