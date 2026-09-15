import { describe, it, expect } from "vitest";
import { databaseNameFromUrl, isTestAuthAllowed, E2E_DATABASE_NAME } from "@/lib/test-auth";

describe("databaseNameFromUrl", () => {
  it("returns the path segment of a Postgres URL", () => {
    expect(databaseNameFromUrl("postgresql://postgres:postgres@localhost:5432/mise_test")).toBe("mise_test");
    expect(databaseNameFromUrl("postgres://u:p@host/mise_test?schema=public&sslmode=require")).toBe("mise_test");
  });

  it("returns null for missing, malformed or path-less URLs", () => {
    expect(databaseNameFromUrl(undefined)).toBeNull();
    expect(databaseNameFromUrl("")).toBeNull();
    expect(databaseNameFromUrl("not a url")).toBeNull();
    expect(databaseNameFromUrl("postgresql://u:p@host:5432")).toBeNull();
    expect(databaseNameFromUrl("postgresql://u:p@host:5432/")).toBeNull();
  });

  it("does not mistake user or host for the database name", () => {
    expect(databaseNameFromUrl("postgresql://mise_test:pw@mise_test.example/rezepte")).toBe("rezepte");
  });
});

describe("isTestAuthAllowed", () => {
  const e2eUrl = `postgresql://postgres:postgres@localhost:5432/${E2E_DATABASE_NAME}`;

  it("allows only ALLOW_TEST_AUTH=true together with the E2E database", () => {
    expect(isTestAuthAllowed({ ALLOW_TEST_AUTH: "true", DATABASE_URL: e2eUrl })).toBe(true);
  });

  it("refuses when ALLOW_TEST_AUTH is not exactly \"true\"", () => {
    expect(isTestAuthAllowed({ DATABASE_URL: e2eUrl })).toBe(false);
    expect(isTestAuthAllowed({ ALLOW_TEST_AUTH: "1", DATABASE_URL: e2eUrl })).toBe(false);
    expect(isTestAuthAllowed({ ALLOW_TEST_AUTH: "TRUE", DATABASE_URL: e2eUrl })).toBe(false);
  });

  it("refuses when DATABASE_URL is missing or names another database", () => {
    expect(isTestAuthAllowed({ ALLOW_TEST_AUTH: "true" })).toBe(false);
    expect(isTestAuthAllowed({ ALLOW_TEST_AUTH: "true", DATABASE_URL: "postgresql://u:p@host/railway" })).toBe(false);
    expect(isTestAuthAllowed({ ALLOW_TEST_AUTH: "true", DATABASE_URL: "postgresql://u:p@host/rezepte" })).toBe(false);
  });

  it("refuses when the E2E name only appears outside the path", () => {
    expect(
      isTestAuthAllowed({
        ALLOW_TEST_AUTH: "true",
        DATABASE_URL: `postgresql://${E2E_DATABASE_NAME}:pw@${E2E_DATABASE_NAME}.example/rezepte?app=${E2E_DATABASE_NAME}`,
      })
    ).toBe(false);
  });
});
