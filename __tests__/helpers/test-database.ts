import { databaseNameFromUrl, E2E_DATABASE_NAME } from "../../src/lib/test-auth";
import { datenbankFehler } from "../../scripts/schaufenster/pruefung";

/**
 * Bricht ab, wenn die Integrationstests auf eine andere Datenbank als `mise_test`
 * zeigen würden. Sie legen Daten an und räumen sie wieder weg; gegen eine echte
 * Datenbank soll das nie laufen. Geprüft wird wie beim Schaufenster-Skript, was
 * `pg` wirklich nimmt: Datenbankname und lokaler Host, ohne `?host=`,
 * `?hostaddr=` oder `?port=`.
 * Gelesen werden nur Name und Host, nie Zugangsdaten.
 */
export function assertTestDatabase(url: string | undefined): void {
  const fehler = datenbankFehler(url);
  if (!fehler) return;

  const name = databaseNameFromUrl(url);
  let host = "(unbekannt)";
  try {
    // Bei mehrfachem `?host=` nimmt `pg` den letzten.
    if (url) host = new URL(url).searchParams.getAll("host").at(-1) ?? new URL(url).host;
  } catch {
    /* URL nicht lesbar, Host bleibt unbekannt */
  }
  throw new Error(
    `Integrationstests abgebrochen, bevor etwas geschrieben wurde: Die Zieldatenbank heißt "${name ?? "(keine)"}" (Host ${host}), erwartet wird "${E2E_DATABASE_NAME}" auf localhost. ${fehler} ` +
      `TEST_DATABASE_URL auf eine Wegwerf-Datenbank namens ${E2E_DATABASE_NAME} setzen (siehe AGENTS.md, "Running against a local database"). ` +
      `Ohne TEST_DATABASE_URL gilt die DATABASE_URL aus .env, und die darf hier nicht benutzt werden.`
  );
}
