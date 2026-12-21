/**
 * Vitest integration setup — must run BEFORE any test file imports.
 * Sets DATABASE_URL to TEST_DATABASE_URL so that @/lib/prisma uses the
 * right connection when its singleton is created at module-load time.
 */
import { config as dotenvConfig } from "dotenv";
import { assertTestDatabase } from "./test-database";

// Load in priority order (dotenv skips keys that are already set)
dotenvConfig({ path: ".env.test.local" });
dotenvConfig({ path: ".env.test" });
dotenvConfig({ path: ".env" });

// Forward TEST_DATABASE_URL → DATABASE_URL so the route handler's Prisma
// singleton picks up the test database on first import
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

// Schreibende Tests nie gegen eine andere Datenbank als `mise_test` laufen lassen.
// Fehlt TEST_DATABASE_URL, bleibt die DATABASE_URL aus .env übrig; hier fällt das auf.
assertTestDatabase(process.env.DATABASE_URL);
