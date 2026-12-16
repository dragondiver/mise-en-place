import { describe, it, expect, vi, afterEach } from "vitest";
import {
  CUISINES,
  berlinMonth,
  cleanCuisine,
  cleanDiet,
  cleanSeasonMonths,
  buildProfilePrompt,
  dietHints,
  firstJsonObject,
  inSeason,
  isVegan,
  isVegetarian,
  monthRanges,
  parseRecipeProfile,
} from "@/lib/cuisines";

afterEach(() => vi.restoreAllMocks());

describe("Küchenliste (#157)", () => {
  it("hat die elf entschiedenen Küchen", () => {
    expect([...CUISINES]).toEqual([
      "deutsch", "italienisch", "französisch", "spanisch", "griechisch", "orientalisch",
      "indisch", "asiatisch", "mexikanisch", "amerikanisch", "international",
    ]);
  });

  it("nimmt nur Werte der Liste, Schreibung egal", () => {
    expect(cleanCuisine(" Italienisch ")).toBe("italienisch");
    expect(cleanCuisine("Französisch")).toBe("französisch");
    expect(cleanCuisine("thailändisch")).toBeNull();
    expect(cleanCuisine(7)).toBeNull();
    expect(cleanCuisine(null)).toBeNull();
  });

  it("Diät: vegan, vegetarisch, fleisch", () => {
    expect(cleanDiet("Vegan")).toBe("vegan");
    expect(cleanDiet("pescetarisch")).toBeNull();
  });
});

describe("cleanSeasonMonths", () => {
  it("nur ganze Zahlen 1 bis 12, ohne Doppelte, aufsteigend", () => {
    expect(cleanSeasonMonths([6, 4, 5, 5, 0, 13, 2.5, "7", null, 12])).toEqual([4, 5, 6, 12]);
  });
  it("kein Array: leer", () => {
    expect(cleanSeasonMonths("4,5")).toEqual([]);
    expect(cleanSeasonMonths(undefined)).toEqual([]);
  });
});

describe("parseRecipeProfile (Fake-Antworten des Modells)", () => {
  it("liest ein sauberes Objekt", () => {
    expect(parseRecipeProfile('{"cuisine":"italienisch","diet":"vegetarisch","seasonMonths":[9,8,8,10]}')).toEqual({
      cuisine: "italienisch",
      diet: "vegetarisch",
      seasonMonths: [8, 9, 10],
    });
  });

  it("findet das Objekt auch zwischen Erklärungen und in Markdown", () => {
    const text = 'Hier das Urteil:\n```json\n{"cuisine": "indisch", "diet": "vegan", "seasonMonths": [1,2,3,4,5,6,7,8,9,10,11,12]}\n```';
    expect(parseRecipeProfile(text)).toMatchObject({ cuisine: "indisch", diet: "vegan" });
  });

  it("verwirft eine Küche außerhalb der Liste, behält die anderen Felder und schreibt ins Log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseRecipeProfile('{"cuisine":"thailändisch","diet":"vegan","seasonMonths":[6]}')).toEqual({
      cuisine: null,
      diet: "vegan",
      seasonMonths: [6],
    });
    expect(warn).toHaveBeenCalledOnce();
  });

  it("ohne ein brauchbares Feld, bei kaputtem JSON oder ohne Objekt: null", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseRecipeProfile('{"cuisine":"mars","diet":"x","seasonMonths":[99]}')).toBeNull();
    expect(parseRecipeProfile("{kaputt}")).toBeNull();
    expect(parseRecipeProfile("[]")).toBeNull();
    expect(parseRecipeProfile("keine Ahnung")).toBeNull();
  });
});

describe("inSeason", () => {
  const jan = new Date("2026-01-15T12:00:00Z");
  const jul = new Date("2026-07-15T12:00:00Z");

  it("ja, nein und unbekannt", () => {
    expect(inSeason([6, 7, 8], jul)).toBe(true);
    expect(inSeason([6, 7, 8], jan)).toBe(false);
    expect(inSeason([], jul)).toBeNull();
  });

  it("zwölf Monate sind ganzjährig", () => {
    const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    expect(inSeason(all, jan)).toBe(true);
    expect(inSeason(all, jul)).toBe(true);
  });

  it("der Monat gilt nach Berliner Zeit, nicht nach UTC", () => {
    // 31.12. 23:30 UTC ist in Berlin schon der 1. Januar.
    const silvester = new Date("2026-12-31T23:30:00Z");
    expect(berlinMonth(silvester)).toBe(1);
    expect(inSeason([1], silvester)).toBe(true);
    expect(inSeason([12], silvester)).toBe(false);
    // Sommerzeit: 30.6. 22:30 UTC ist in Berlin schon der 1. Juli.
    expect(berlinMonth(new Date("2026-06-30T22:30:00Z"))).toBe(7);
  });
});

describe("vegetarisch und vegan", () => {
  it("vegetarisch zeigt auch vegane Rezepte, ohne Urteil unbekannt", () => {
    expect(isVegetarian("vegan")).toBe(true);
    expect(isVegetarian("vegetarisch")).toBe(true);
    expect(isVegetarian("fleisch")).toBe(false);
    expect(isVegetarian(null)).toBeNull();
  });
  it("vegan nur vegan", () => {
    expect(isVegan("vegan")).toBe(true);
    expect(isVegan("vegetarisch")).toBe(false);
    expect(isVegan(null)).toBeNull();
  });
});

describe("dietHints (Probelauf des Nachlaufs)", () => {
  it("meldet ein Tierwort bei vegetarisch und vegan", () => {
    expect(dietHints("vegetarisch", ["Zwiebel", "Speckwürfel", "Hackfleisch"])).toEqual(["Speckwürfel", "Hackfleisch"]);
    expect(dietHints("vegan", ["Sahne", "Reis", "Hühnerbrühe"])).toEqual(["Sahne"]);
  });
  it("Milchprodukte und Ei stören nur bei vegan", () => {
    expect(dietHints("vegetarisch", ["Butter", "Käse", "Ei"])).toEqual([]);
    expect(dietHints("vegan", ["Butter", "Eier", "Ei", "Reis", "Weizenmehl"])).toEqual(["Butter", "Eier", "Ei"]);
  });
  it("pflanzliche Ersatzprodukte lösen nichts aus", () => {
    expect(dietHints("vegan", ["Kokosmilch", "Hafermilch", "Erdnussbutter", "Fleischtomate"])).toEqual([]);
  });
  it("bei Fleisch oder ohne Urteil gibt es keine Hinweise", () => {
    expect(dietHints("fleisch", ["Hackfleisch"])).toEqual([]);
    expect(dietHints(null, ["Hackfleisch"])).toEqual([]);
  });
});

describe("dietHints: gehackt ist kein Hack (Probelauf 16.12.)", () => {
  const gehackt = [
    "Knoblauchzehen, gehackt",
    "Petersilie, grob gehackt",
    "Zwiebel, feingehackt",
    "Koriander, grobgehackt",
    "Gehackte Tomaten",
    "Walnüsse, gehackt",
    "Kräuter zum Hacken",
  ];
  it("meldet gehackte Zutaten nicht", () => {
    expect(dietHints("vegetarisch", gehackt)).toEqual([]);
    expect(dietHints("vegan", gehackt)).toEqual([]);
  });
  it("meldet Hackfleisch und Verwandte weiter", () => {
    const tier = ["Hackfleisch", "Rinderhack", "Hack gemischt", "Hackbällchen", "Hackepeter"];
    expect(dietHints("vegetarisch", tier)).toEqual(tier);
  });
  it("gemischt: nur das Fleisch bleibt", () => {
    expect(dietHints("vegetarisch", ["Zwiebel, gehackt", "Rinderhack", "Gehackte Tomaten"])).toEqual(["Rinderhack"]);
  });
});

describe("parseRecipeProfile: Antwortformen", () => {
  const json = '{"cuisine": "indisch", "diet": "vegetarisch", "seasonMonths": [1, 2]}';
  const erwartet = { cuisine: "indisch", diet: "vegetarisch", seasonMonths: [1, 2] };
  it("liest ein JSON in Markdown-Zäunen", () => {
    expect(parseRecipeProfile("```json\n" + json + "\n```")).toEqual(erwartet);
  });
  it("liest das Objekt, wenn danach Text mit Klammern folgt", () => {
    expect(parseRecipeProfile(json + "\nHinweis: {siehe oben}")).toEqual(erwartet);
  });
  it("liest das Objekt, wenn davor Text steht", () => {
    expect(parseRecipeProfile("Hier das Urteil: " + json)).toEqual(erwartet);
  });
  it("Klammern in Strings zählen nicht", () => {
    expect(firstJsonObject('{"a": "}{", "b": 1} {"c": 2}')).toBe('{"a": "}{", "b": 1}');
  });
  it("abgeschnittene Antwort ergibt null", () => {
    expect(parseRecipeProfile('{"cuisine": "indisch", "diet": "vegetar')).toBeNull();
  });
  it("Text ohne JSON ergibt null", () => {
    expect(parseRecipeProfile("Das Gericht ist vegetarisch.")).toBeNull();
  });
});

describe("buildProfilePrompt (Diät-Regeln)", () => {
  const prompt = buildProfilePrompt(
    "Rote-Linsen-Dal mit Kartoffel und Fenchel",
    ["Rote Linsen", "Ghee (oder Olivenöl)", "Fenchel"],
    ["Fenchel"],
    ["vegetarisch", "indisch"]
  );
  it("enthält Titel, Zutaten, Hauptzutaten und Tags", () => {
    expect(prompt).toContain("Rezept: Rote-Linsen-Dal mit Kartoffel und Fenchel");
    expect(prompt).toContain("- Ghee (oder Olivenöl)");
    expect(prompt).toContain("Hauptzutaten: Fenchel");
    expect(prompt).toContain("Tags des Rezepts (Hinweis, kein Urteil): vegetarisch, indisch");
  });
  it("sagt, dass eine pflanzliche Alternative zählt und Ghee, Butter, Ei vegetarisch sind", () => {
    expect(prompt).toContain("Hühnerbrühe oder Gemüsebrühe");
    expect(prompt).toContain("zählt die Alternative");
    expect(prompt).toContain("Butter, Ghee, Käse, Parmesan, Ei und Honig sind vegetarisch");
  });
  it("lässt Fisch bei fleisch", () => {
    expect(prompt).toMatch(/Fisch und Meeresfrüchte.*"fleisch"/);
  });
  it("lässt die Tag-Zeile ohne Tags weg", () => {
    expect(buildProfilePrompt("X", ["Salz"])).not.toContain("Tags des Rezepts (Hinweis");
  });
});

describe("monthRanges (Anzeige der Saison)", () => {
  it("fasst zusammenhängende Monate zusammen", () => {
    expect(monthRanges([4, 5, 6])).toEqual([[4, 6]]);
    expect(monthRanges([9, 4, 5, 6])).toEqual([[4, 6], [9, 9]]);
  });
  it("verbindet Dezember und Januar", () => {
    expect(monthRanges([11, 12, 1, 2])).toEqual([[11, 2]]);
  });
  it("zwölf Monate sind ein Bereich, leer ist leer", () => {
    expect(monthRanges([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toEqual([[1, 12]]);
    expect(monthRanges([])).toEqual([]);
  });
});

describe("Küche deutsch/österreichisch (#157)", () => {
  it("der Prompt zählt Österreich zu deutsch, der Schlüssel bleibt deutsch", () => {
    const prompt = buildProfilePrompt("Kaiserschmarrn", ["Mehl", "Eier"]);
    expect(prompt).toMatch(/deutsch: Deutschland und Österreich/);
    expect(CUISINES).toContain("deutsch");
  });
});
