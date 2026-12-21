import { describe, it, expect } from "vitest";
import { assertTestDatabase } from "../helpers/test-database";

describe("assertTestDatabase", () => {
  it("lässt mise_test durch", () => {
    expect(() => assertTestDatabase("postgresql://postgres:postgres@localhost:5432/mise_test")).not.toThrow();
  });

  it("bricht bei einer anderen Datenbank ab und nennt Name und Host, aber keine Zugangsdaten", () => {
    const url = "postgresql://nutzer:geheimesPasswort@db.example.com:5432/railway";
    expect(() => assertTestDatabase(url)).toThrow(/"railway"/);
    expect(() => assertTestDatabase(url)).toThrow(/db\.example\.com/);
    try {
      assertTestDatabase(url);
    } catch (e) {
      expect(String(e)).not.toContain("geheimesPasswort");
      expect(String(e)).not.toContain("nutzer");
    }
  });

  it("bricht ab, wenn mise_test nur im Host oder Benutzer steht", () => {
    expect(() => assertTestDatabase("postgresql://mise_test:pw@mise_test.example.com:5432/postgres")).toThrow();
  });

  it("bricht ab, wenn keine URL gesetzt ist oder der Pfad fehlt", () => {
    expect(() => assertTestDatabase(undefined)).toThrow(/"\(keine\)"/);
    expect(() => assertTestDatabase("postgresql://postgres:postgres@localhost:5432")).toThrow();
  });
});
