import { parse } from "pg-connection-string";
import { E2E_DATABASE_NAME } from "../../src/lib/test-auth";

const LOKAL = ["localhost", "127.0.0.1", "::1"];
/** Query-Parameter, mit denen der Treiber das Ziel der Verbindung überschreibt. */
const ZIEL_PARAMETER = ["host", "hostaddr", "port"];

/**
 * Grund der Ablehnung oder null, wenn die URL die Wegwerf-Datenbank auf localhost ist.
 *
 * Geprüft wird, was der Treiber (`pg` über `pg-connection-string`) wirklich nimmt, nicht
 * die URL-Syntax: `?host=`, `?hostaddr=` und `?port=` in der Query überschreiben den Teil
 * vor dem Fragezeichen, deshalb werden sie abgelehnt. Socket-Pfade (Host beginnt mit `/`)
 * fallen durch die Host-Liste.
 */
export function datenbankFehler(url: string | undefined): string | null {
  if (!url) return "DATABASE_URL ist nicht gesetzt.";
  let query: URLSearchParams;
  let config: ReturnType<typeof parse>;
  try {
    query = new URL(url).searchParams;
    config = parse(url);
  } catch {
    return "DATABASE_URL lässt sich nicht lesen.";
  }
  for (const key of ZIEL_PARAMETER) {
    if (query.has(key)) return `DATABASE_URL enthält den Query-Parameter "${key}", der das Ziel der Verbindung ändert.`;
  }
  if (config.database !== E2E_DATABASE_NAME) {
    return `DATABASE_URL zeigt auf Datenbank "${config.database ?? "(keine)"}".`;
  }
  const host = config.host ?? "";
  if (!LOKAL.includes(host)) return `DATABASE_URL zeigt auf Host "${host || "(keiner)"}".`;
  return null;
}
