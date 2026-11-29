import { describe, it, expect } from "vitest";
import { datenbankFehler } from "../../scripts/schaufenster/pruefung";

const DB = "mise_test";

describe("datenbankFehler (Schutz des Schaufenster-Seeds)", () => {
  it.each([
    ["localhost", `postgresql://postgres:postgres@localhost:5432/${DB}`],
    ["127.0.0.1", `postgresql://postgres:postgres@127.0.0.1:5432/${DB}`],
    ["::1", `postgresql://postgres:postgres@[::1]:5432/${DB}`],
    ["localhost ohne Port", `postgresql://postgres:postgres@localhost/${DB}`],
    ["ungefährlicher Parameter", `postgresql://postgres:postgres@localhost:5432/${DB}?sslmode=disable`],
  ])("lässt %s durch", (_n, url) => {
    expect(datenbankFehler(url)).toBeNull();
  });

  it.each([
    ["fehlende URL", undefined],
    ["leere URL", ""],
    ["fremder Host", `postgresql://postgres:postgres@db.example.com:5432/${DB}`],
    ["Datenbank railway", "postgresql://postgres:postgres@localhost:5432/railway"],
    ["?host= fremd", `postgresql://postgres:postgres@localhost:5432/${DB}?host=evil.example`],
    ["?host= Socket-Pfad", `postgresql://postgres:postgres@localhost:5432/${DB}?host=/tmp`],
    ["?hostaddr=", `postgresql://postgres:postgres@localhost:5432/${DB}?hostaddr=203.0.113.7`],
    ["?port=", `postgresql://postgres:postgres@localhost:5432/${DB}?port=6543`],
    ["Socket-Pfad als Host", `postgresql://postgres:postgres@%2Ftmp/${DB}`],
    ["Socket ohne Host, host= in der Query", `postgresql:///${DB}?host=/var/run/postgresql`],
    ["Host mit localhost im Namen", `postgresql://postgres:postgres@localhost.evil.example:5432/${DB}`],
    ["localhost nur im Benutzer", `postgresql://localhost:x@evil.example:5432/${DB}`],
  ])("lehnt %s ab", (_n, url) => {
    expect(datenbankFehler(url)).not.toBeNull();
  });
});
