/**
 * Vitest integration setup — must run BEFORE any test file imports.
 * Sets DATABASE_URL to TEST_DATABASE_URL so that @/lib/prisma uses the
 * right connection when its singleton is created at module-load time.
 */
import { config as dotenvConfig } from "dotenv";

// Load in priority order (dotenv skips keys that are already set)
dotenvConfig({ path: ".env.test.local" });
dotenvConfig({ path: ".env.test" });
dotenvConfig({ path: ".env" });

// Forward TEST_DATABASE_URL → DATABASE_URL so the route handler's Prisma
// singleton picks up the test database on first import
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}
