import { describe, expect, it } from "vitest";
import { parseReiterParam, parseSchrittParam, parseSprung, standSchritt, standUebersicht, zielIndex, zielReiter } from "@/lib/kd-sprung";

const q = "kd-rueckweg";

describe("parseSprung", () => {
  it("nimmt schritt und um an", () => {
    expect(parseSprung({ quelle: q, befehl: "schritt", nummer: 4 })).toEqual({ befehl: "schritt", nummer: 4 });
    expect(parseSprung({ quelle: q, befehl: "um", anzahl: -2 })).toEqual({ befehl: "um", anzahl: -2 });
  });
  it("lehnt fremde Quelle, Null, Kommazahlen und Strings ab", () => {
    expect(parseSprung({ quelle: "andere", befehl: "schritt", nummer: 4 })).toBeNull();
    expect(parseSprung({ befehl: "schritt", nummer: 4 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "schritt", nummer: 0 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "schritt", nummer: 1.5 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "schritt", nummer: "4" })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "um", anzahl: 0 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "wasanderes" })).toBeNull();
    expect(parseSprung(null)).toBeNull();
    expect(parseSprung("text")).toBeNull();
  });
});

describe("zielIndex", () => {
  it("schritt n ist Index n-1, außerhalb null", () => {
    expect(zielIndex({ befehl: "schritt", nummer: 5 }, 0, 6)).toBe(4);
    expect(zielIndex({ befehl: "schritt", nummer: 6 }, 0, 6)).toBe(5);
    expect(zielIndex({ befehl: "schritt", nummer: 7 }, 0, 6)).toBeNull();
  });
  it("um zählt vom aktuellen Schritt", () => {
    expect(zielIndex({ befehl: "um", anzahl: 3 }, 1, 6)).toBe(4);
    expect(zielIndex({ befehl: "um", anzahl: -2 }, 3, 6)).toBe(1);
    expect(zielIndex({ befehl: "um", anzahl: 5 }, 3, 6)).toBeNull();
    expect(zielIndex({ befehl: "um", anzahl: -4 }, 3, 6)).toBeNull();
  });
  it("auf der Übersicht (aktuell -1) ergibt um k den Schritt k, rückwärts nichts", () => {
    expect(zielIndex({ befehl: "um", anzahl: 2 }, -1, 6)).toBe(1);
    expect(zielIndex({ befehl: "um", anzahl: -1 }, -1, 6)).toBeNull();
  });
});

describe("parseSchrittParam", () => {
  it("1-basiert im ersten Reiter, sonst null", () => {
    expect(parseSchrittParam("3", 6)).toBe(2);
    expect(parseSchrittParam("7", 6)).toBeNull();
    expect(parseSchrittParam("0", 6)).toBeNull();
    expect(parseSchrittParam("x", 6)).toBeNull();
    expect(parseSchrittParam(null, 6)).toBeNull();
  });
});

describe("Stand-Attribute", () => {
  it("Schritt: alle Felder, Reiter leer ohne Reiter", () => {
    expect(standSchritt({ schritt: 2, schritte: 6, seite: 1, seiten: 2, reiter: "" })).toEqual({
      "data-kd-stand": "",
      "data-kd-ansicht": "schritt",
      "data-kd-schritt": 2,
      "data-kd-schritte": 6,
      "data-kd-seite": 1,
      "data-kd-seiten": 2,
      "data-kd-reiter": "",
    });
  });
  it("Übersicht: nur ansicht und schritte", () => {
    expect(standUebersicht(6)).toEqual({ "data-kd-stand": "", "data-kd-ansicht": "uebersicht", "data-kd-schritte": 6 });
    expect(standUebersicht(null)).toEqual({ "data-kd-stand": "", "data-kd-ansicht": "uebersicht" });
  });
});

describe("Befehl reiter", () => {
  it("parst mit und ohne nummer", () => {
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 2 })).toEqual({ befehl: "reiter", reiter: 2 });
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 2, nummer: 3 })).toEqual({ befehl: "reiter", reiter: 2, nummer: 3 });
  });
  it("lehnt ungültige Werte ab", () => {
    expect(parseSprung({ quelle: q, befehl: "reiter" })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 0 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 1.5 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: "2" })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 1, nummer: 0 })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 1, nummer: "2" })).toBeNull();
    expect(parseSprung({ quelle: q, befehl: "reiter", reiter: 1, nummer: null })).toBeNull();
  });
  it("zielReiter: 0-basiert, außerhalb null, zielIndex ignoriert reiter", () => {
    const z = [3, 4];
    expect(zielReiter({ befehl: "reiter", reiter: 2 }, z)).toEqual({ reiter: 1, schritt: null });
    expect(zielReiter({ befehl: "reiter", reiter: 2, nummer: 4 }, z)).toEqual({ reiter: 1, schritt: 3 });
    expect(zielReiter({ befehl: "reiter", reiter: 1, nummer: 4 }, z)).toBeNull();
    expect(zielReiter({ befehl: "reiter", reiter: 3 }, z)).toBeNull();
    expect(zielReiter({ befehl: "schritt", nummer: 1 }, z)).toBeNull();
    expect(zielIndex({ befehl: "reiter", reiter: 1, nummer: 1 }, 0, 6)).toBeNull();
  });
  it("parseReiterParam", () => {
    expect(parseReiterParam("2", 2)).toBe(1);
    expect(parseReiterParam("3", 2)).toBeNull();
    expect(parseReiterParam("0", 2)).toBeNull();
    expect(parseReiterParam("x", 2)).toBeNull();
    expect(parseReiterParam(undefined, 2)).toBeNull();
  });
  it("Stand-Attribute: reiterliste nur mit Reitern", () => {
    const liste = [{ name: "Ganzes Hähnchen", schritte: 3 }, { name: "Pommes Spezial", schritte: 4 }];
    const json = '[{"name":"Ganzes Hähnchen","schritte":3},{"name":"Pommes Spezial","schritte":4}]';
    expect(standUebersicht(3, liste)).toMatchObject({ "data-kd-reiter": "Ganzes Hähnchen", "data-kd-reiterliste": json });
    expect(standUebersicht(3, [])).not.toHaveProperty("data-kd-reiterliste");
    expect(standUebersicht(3)).not.toHaveProperty("data-kd-reiter");
    const s = { schritt: 1, schritte: 3, seite: 1, seiten: 1, reiter: "Ganzes Hähnchen" };
    expect(standSchritt({ ...s, reiterliste: liste })).toMatchObject({ "data-kd-reiterliste": json });
    expect(standSchritt({ ...s, reiterliste: null })).not.toHaveProperty("data-kd-reiterliste");
    expect(standSchritt(s)).not.toHaveProperty("data-kd-reiterliste");
  });
});
