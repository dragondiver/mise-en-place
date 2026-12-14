import { describe, expect, it } from "vitest";
import { parseSchrittParam, parseSprung, standSchritt, standUebersicht, zielIndex } from "@/lib/kd-sprung";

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
