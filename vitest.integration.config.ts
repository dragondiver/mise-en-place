import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["__tests__/api/**/*.integration.test.ts"],
    // setup-env runs before any test file so DATABASE_URL is set before
    // @/lib/prisma singleton is created on first import
    setupFiles: ["__tests__/helpers/setup-env.ts"],
    env: { NODE_ENV: "test" },
    // Railway DB is in Singapore — allow enough time for multi-insert transactions
    testTimeout: 20000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
