import { databaseNameFromUrl, E2E_DATABASE_NAME } from "../../src/lib/test-auth";

/**
 * Bricht ab, wenn die Integrationstests auf eine andere Datenbank als `mise_test`
 * zeigen würden. Sie legen Daten an und räumen sie wieder weg; gegen eine echte
 * Datenbank soll das nie laufen. Geprüft wird der Datenbankname, nicht der Host,
 * damit auch eine lokale Postgres-Instanz mit anderem Namen abgelehnt wird.
 * Gelesen werden nur Name und Host, nie Zugangsdaten.
 */
export function assertTestDatabase(url: string | undefined): void {
  const name = databaseNameFromUrl(url);
  if (name === E2E_DATABASE_NAME) return;

  let host = "(unbekannt)";
  try {
    if (url) host = new URL(url).host;
  } catch {
    /* URL nicht lesbar, Host bleibt unbekannt */
  }
  throw new Error(
    `Integrationstests abgebrochen, bevor etwas geschrieben wurde: Die Zieldatenbank heißt "${name ?? "(keine)"}" (Host ${host}), erwartet wird "${E2E_DATABASE_NAME}". ` +
      `TEST_DATABASE_URL auf eine Wegwerf-Datenbank namens ${E2E_DATABASE_NAME} setzen (siehe AGENTS.md, "Running against a local database"). ` +
      `Ohne TEST_DATABASE_URL gilt die DATABASE_URL aus .env, und die darf hier nicht benutzt werden.`
  );
}
