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

  it("lässt 127.0.0.1 und ::1 durch", () => {
    expect(() => assertTestDatabase("postgresql://postgres:postgres@127.0.0.1:5433/mise_test")).not.toThrow();
    expect(() => assertTestDatabase("postgresql://postgres:postgres@[::1]:5432/mise_test")).not.toThrow();
  });

  it("bricht bei mise_test auf einem entfernten Host ab (#398)", () => {
    expect(() => assertTestDatabase("postgresql://p:p@db.example.com:5432/mise_test")).toThrow(/db\.example\.com/);
    expect(() => assertTestDatabase("postgresql://p:p@localhost.example.com/mise_test")).toThrow();
    expect(() => assertTestDatabase("postgresql://p:p@localhost/mise_test?host=db.example.com")).toThrow(/db\.example\.com/);
    expect(() =>
      assertTestDatabase("postgresql://p:p@localhost/mise_test?host=localhost&host=db.example.com")
    ).toThrow(/db\.example\.com/);
  });

  it("bricht ab, wenn mise_test nur im Host oder Benutzer steht", () => {
    expect(() => assertTestDatabase("postgresql://mise_test:pw@mise_test.example.com:5432/postgres")).toThrow();
  });

  it("bricht ab, wenn keine URL gesetzt ist oder der Pfad fehlt", () => {
    expect(() => assertTestDatabase(undefined)).toThrow(/"\(keine\)"/);
    expect(() => assertTestDatabase("postgresql://postgres:postgres@localhost:5432")).toThrow();
  });
});
