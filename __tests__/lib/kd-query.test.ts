import { describe, it, expect } from "vitest";
import { splitSearchWords, SEARCH_MAX_WORDS } from "@/lib/kd-query";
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
  it("ohne bleibt ein Wort, Verneinung gibt es nicht", () => {
    expect(splitSearchWords("ohne Fisch")).toEqual(["ohne", "Fisch"]);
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
