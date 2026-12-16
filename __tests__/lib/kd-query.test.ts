import { describe, it, expect } from "vitest";
import { splitSearchWords, parseSearchQuery, SEARCH_MAX_WORDS, SEARCH_MAX_EXCLUDES } from "@/lib/kd-query";
import { expandSearchTerms } from "@/lib/kochbuch-gruppen";

describe("splitSearchWords (#281)", () => {
  it("entfernt Füllwörter aus einem diktierten Satz", () => {
    expect(splitSearchWords("Irgendwas mit Fisch")).toEqual(["Fisch"]);
    expect(splitSearchWords("Ich möchte bitte ein Rezept für Fisch und Nudeln")).toEqual(["Fisch", "Nudeln"]);
  });
  it("ein einzelnes Wort bleibt wie es ist", () => {
    expect(splitSearchWords("Linsencurry")).toEqual(["Linsencurry"]);
    expect(splitSearchWords("Hokkaido-Kürbis")).toEqual(["Hokkaido-Kürbis"]);
  });
  it("nur Füllwörter oder leer: keine Wörter", () => {
    expect(splitSearchWords("irgendwas mit")).toEqual([]);
    expect(splitSearchWords("  ")).toEqual([]);
    expect(splitSearchWords("?!")).toEqual([]);
  });
  it("entfernt Satzzeichen und Doppelte, begrenzt die Anzahl", () => {
    expect(splitSearchWords("Fisch, Nudeln. fisch!")).toEqual(["Fisch", "Nudeln"]);
    expect(splitSearchWords("a1 b2 c3 d4 e5 f6 g7")).toHaveLength(SEARCH_MAX_WORDS);
  });
  it("NFD-Umlaute (Diktat, macOS) zählen wie NFC", () => {
    expect(splitSearchWords("Gemu\u0308se Ho\u0308rnchen".normalize("NFD"))).toEqual(["Gemüse", "Hörnchen"]);
    expect(splitSearchWords("mo\u0308chte Fisch".normalize("NFD"))).toEqual(["Fisch"]);
  });
  it("verwirft Einzelbuchstaben", () => {
    expect(splitSearchWords("Mama's Suppe")).toEqual(["Mama", "Suppe"]);
  });
  it("Gericht und Lust sind Füllwörter", () => {
    expect(splitSearchWords("Ein Gericht mit Fisch")).toEqual(["Fisch"]);
    expect(splitSearchWords("Ich habe Lust auf ein leckeres Gericht")).toEqual([]);
  });
  it("splitSearchWords liefert nur die Suchwörter, ohne Ausschlüsse", () => {
    expect(splitSearchWords("Kürbis ohne Sahne")).toEqual(["Kürbis"]);
    expect(splitSearchWords("ohne Fisch")).toEqual([]);
  });
});

describe("parseSearchQuery (#343)", () => {
  it("Kürbis ohne Sahne", () => {
    expect(parseSearchQuery("Kürbis ohne Sahne")).toEqual({ include: ["Kürbis"], exclude: ["Sahne"] });
  });
  it("ohne Sahne und Ei: der Ausschluss geht über und weiter", () => {
    expect(parseSearchQuery("ohne Sahne und Ei")).toEqual({ include: [], exclude: ["Sahne", "Ei"] });
    expect(parseSearchQuery("ohne Sahne, Käse oder Ei")).toEqual({ include: [], exclude: ["Sahne", "Käse", "Ei"] });
  });
  it("keine Sahne mit Kürbis: mit beendet den Ausschluss", () => {
    expect(parseSearchQuery("keine Sahne mit Kürbis")).toEqual({ include: ["Kürbis"], exclude: ["Sahne"] });
    expect(parseSearchQuery("Ich möchte kein Fleisch, keinen Fisch")).toEqual({ include: [], exclude: ["Fleisch", "Fisch"] });
  });
  it("ohne allein: nichts", () => {
    expect(parseSearchQuery("ohne")).toEqual({ include: [], exclude: [] });
    expect(parseSearchQuery("Irgendwas ohne")).toEqual({ include: [], exclude: [] });
  });
  it("Füllwörter im Ausschluss fallen weg", () => {
    expect(parseSearchQuery("Suppe ohne die Sahne")).toEqual({ include: ["Suppe"], exclude: ["Sahne"] });
  });
  it("ein Wort, das einschließt und ausschließt, schließt aus", () => {
    expect(parseSearchQuery("Sahne ohne Sahne")).toEqual({ include: [], exclude: ["Sahne"] });
  });
  it("begrenzt die Ausschlüsse", () => {
    expect(parseSearchQuery("ohne a1 b2 c3 d4 e5 f6 g7").exclude).toHaveLength(SEARCH_MAX_EXCLUDES);
  });
  it("ohne Verneinung wie splitSearchWords", () => {
    expect(parseSearchQuery("Fisch, Nudeln. fisch!")).toEqual({ include: ["Fisch", "Nudeln"], exclude: [] });
  });
});

describe("Mehrfach-Synonyme (#281)", () => {
  it("Fisch sucht auch die Fischsorten", () => {
    const terms = expandSearchTerms("Fisch");
    expect(terms[0]).toBe("Fisch");
    expect(terms).toEqual(expect.arrayContaining(["Lachs", "Kabeljau", "Thunfisch", "Forelle", "Seelachs"]));
    expect(terms).not.toContain("Garnelen");
  });
  it("bestehende Einträge bleiben, auch ohne Diakritika und Groß/Klein", () => {
    expect(expandSearchTerms("Huhn")).toEqual(["Huhn", "Hähnchen"]);
    expect(expandSearchTerms("HÜHNCHEN")).toEqual(["HÜHNCHEN", "Hähnchen"]);
    expect(expandSearchTerms("Lachs")).toEqual(["Lachs"]);
  });
});
