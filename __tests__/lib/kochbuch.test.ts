import { describe, it, expect } from "vitest";
import {
  isProteinRich,
  isFiberRich,
  isQuick,
  isNotCookedRecently,
  buildIngredientIndex,
  unassignedRecipes,
  cleanMainIngredients,
  parseMainIngredients,
  filterIndexEntries,
  matchesIndexSearch,
  expandSearchTerms,
  rankSimilarRecipes,
  ingredientGroupKey,
  groupIngredientIndex,
  searchKochbuch,
  totalMinutes,
  NOT_COOKED_WEEKS,
} from "@/lib/kochbuch";

describe("isProteinRich (EU: >= 20 % der Energie aus Eiweiß)", () => {
  it("trifft den Grenzwert genau bei 20 %", () => {
    expect(isProteinRich(20, 400)).toBe(true); // 80 / 400 = 0.20
    expect(isProteinRich(15, 300)).toBe(true); // 60 / 300 = 0.20
    expect(isProteinRich("12.5", "250")).toBe(true); // Decimal als String
    // Dezimalwerte, die als Float knapp daneben lägen (2,8 * 4 = 11,2 gegen 56 * 0,2)
    expect(isProteinRich("2.8", "56")).toBe(true);
    expect(isProteinRich("2.9", "58")).toBe(true);
    expect(isProteinRich("3.3", "66")).toBe(true);
    expect(isProteinRich("2.79", "56")).toBe(false);
  });
  it("liegt knapp darunter: nein", () => {
    expect(isProteinRich(19.9, 400)).toBe(false);
    expect(isProteinRich(20, 401)).toBe(false);
  });
  it("darüber: ja", () => {
    expect(isProteinRich(30, 400)).toBe(true);
  });
  it("fehlende Werte oder 0 kcal: unbekannt, nicht nein", () => {
    expect(isProteinRich(null, 400)).toBeNull();
    expect(isProteinRich(20, null)).toBeNull();
    expect(isProteinRich(undefined, undefined)).toBeNull();
    expect(isProteinRich(20, 0)).toBeNull();
  });
  it("0 g Eiweiß bei bekannten kcal ist ein echtes nein", () => {
    expect(isProteinRich(0, 400)).toBe(false);
  });
});

describe("isFiberRich (>= 3 g pro 100 kcal)", () => {
  it("trifft den Grenzwert genau bei 3 g/100 kcal", () => {
    expect(isFiberRich(6, 200)).toBe(true);
    expect(isFiberRich(12, 400)).toBe(true);
    expect(isFiberRich("7.5", "250")).toBe(true);
    expect(isFiberRich("0.57", "19")).toBe(true); // 0,57 * 100 = 56,999… als Float
    expect(isFiberRich("0.56", "19")).toBe(false);
  });
  it("knapp darunter: nein", () => {
    expect(isFiberRich(5.9, 200)).toBe(false);
    expect(isFiberRich(6, 201)).toBe(false);
  });
  it("fehlende Werte oder 0 kcal: unbekannt", () => {
    expect(isFiberRich(null, 200)).toBeNull();
    expect(isFiberRich(6, null)).toBeNull();
    expect(isFiberRich(6, 0)).toBeNull();
  });
  it("0 g Ballaststoffe bei bekannten kcal ist nein", () => {
    expect(isFiberRich(0, 200)).toBe(false);
  });
});

describe("isQuick (prep + cook <= 30 min)", () => {
  it("Grenzwert 30 Minuten: ja", () => {
    expect(isQuick(10, 20)).toBe(true);
    expect(isQuick(0, 30)).toBe(true);
  });
  it("31 Minuten: nein", () => {
    expect(isQuick(10, 21)).toBe(false);
  });
  it("fehlt eine Zeit: unbekannt", () => {
    expect(isQuick(null, 20)).toBeNull();
    expect(isQuick(10, null)).toBeNull();
    expect(isQuick(null, null)).toBeNull();
  });
});

describe("isNotCookedRecently (mehr als N Wochen oder nie)", () => {
  const now = new Date("2026-11-03T12:00:00Z");
  const weeksAgo = (w: number, extraMs = 0) =>
    new Date(now.getTime() - w * 7 * 24 * 3600 * 1000 - extraMs);

  it("N ist 6", () => {
    expect(NOT_COOKED_WEEKS).toBe(6);
  });
  it("nie geplant: ja", () => {
    expect(isNotCookedRecently(null, now)).toBe(true);
  });
  it("genau 6 Wochen her: noch nicht 'mehr als'", () => {
    expect(isNotCookedRecently(weeksAgo(6), now)).toBe(false);
  });
  it("kurz über 6 Wochen: ja", () => {
    expect(isNotCookedRecently(weeksAgo(6, 1000), now)).toBe(true);
  });
  it("kürzlich oder in der Zukunft geplant: nein", () => {
    expect(isNotCookedRecently(weeksAgo(1), now)).toBe(false);
    expect(isNotCookedRecently(new Date("2026-12-01"), now)).toBe(false);
  });
});

describe("buildIngredientIndex", () => {
  it("sortiert Hauptzutaten alphabetisch (deutsch) und Rezepte nach Titel, ohne Dubletten", () => {
    const index = buildIngredientIndex([
      { id: "r1", title: "Zwiebelsuppe", mainIngredients: ["Zwiebel", "Zwiebel", "Äpfel"] },
      { id: "r2", title: "Apfelkuchen", mainIngredients: ["Äpfel", "Butter"] },
    ]);
    expect(index.map((e) => e.name)).toEqual(["Äpfel", "Butter", "Zwiebel"]);
    expect(index[0].recipes.map((r) => r.title)).toEqual(["Apfelkuchen", "Zwiebelsuppe"]);
    expect(index[2].recipes).toHaveLength(1);
  });

  it("führt gleiche Namen in anderer Schreibung zusammen", () => {
    const index = buildIngredientIndex([
      { id: "r1", title: "A", mainIngredients: ["Aubergine"] },
      { id: "r2", title: "B", mainIngredients: [" aubergine "] },
    ]);
    expect(index).toHaveLength(1);
    expect(index[0].recipes.map((r) => r.id)).toEqual(["r1", "r2"]);
  });

  it("führt Singular und Plural auf -n zusammen, bei jeder Reihenfolge unter der längeren Form", () => {
    const a = { id: "r1", title: "A", mainIngredients: ["Kichererbse"] };
    const b = { id: "r2", title: "B", mainIngredients: ["Kichererbsen"] };
    for (const rows of [[a, b], [b, a]]) {
      const index = buildIngredientIndex(rows);
      expect(index.map((e) => e.name)).toEqual(["Kichererbsen"]);
      expect(index[0].recipes.map((r) => r.id)).toEqual(["r1", "r2"]);
    }
  });

  it("lässt Rezepte ohne Urteil aus dem Index, sie landen bei unassignedRecipes", () => {
    const rows = [
      { id: "r1", title: "Zucchini", mainIngredients: [] },
      { id: "r2", title: "Aubergine", mainIngredients: ["Aubergine"] },
      { id: "r3", title: "Apfel", mainIngredients: ["  "] },
    ];
    expect(buildIngredientIndex(rows).map((e) => e.name)).toEqual(["Aubergine"]);
    expect(unassignedRecipes(rows).map((r) => r.title)).toEqual(["Apfel", "Zucchini"]);
  });
});

describe("cleanMainIngredients", () => {
  it("wirft Salz, Pfeffer und Wasser hinaus, in jeder Schreibung", () => {
    expect(cleanMainIngredients(["Salz", " salz ", "PFEFFER", "Salz & Pfeffer", "Wasser", "Linsen"])).toEqual(["Linsen"]);
  });
  it("behält Zutaten, die nur so ähnlich heißen", () => {
    expect(cleanMainIngredients(["Pfefferschote", "Salzzitrone"])).toEqual(["Pfefferschote", "Salzzitrone"]);
  });
  it("entfernt Dubletten und kappt bei der Höchstzahl", () => {
    expect(cleanMainIngredients(["A", "a", "B", "C", "D"])).toEqual(["A", "B", "C"]);
  });
  it("erträgt falsche Formen", () => {
    expect(cleanMainIngredients("Linsen")).toEqual([]);
    expect(cleanMainIngredients(null)).toEqual([]);
    expect(cleanMainIngredients([1, null, "", "Linsen"])).toEqual(["Linsen"]);
  });
});

describe("Suchfeld im Index", () => {
  const entries = [
    { name: "Aubergine", recipes: [{ id: "1", title: "Rauchige Pasta" }, { id: "2", title: "Parmigiana" }] },
    { name: "Hähnchen", recipes: [{ id: "3", title: "Coq au Riesling" }, { id: "1", title: "Rauchige Pasta" }] },
  ];
  it("zeigt alle Rezepte, wenn der Zutatenname passt", () => {
    expect(filterIndexEntries(entries, "auberg").map((e) => e.recipes.length)).toEqual([2]);
  });
  it("findet ohne Umlaut und mit Plural-n", () => {
    expect(filterIndexEntries(entries, "hahnchen").map((e) => e.name)).toEqual(["Hähnchen"]);
    expect(filterIndexEntries(entries, "Auberginen").map((e) => e.name)).toEqual(["Aubergine"]);
  });
  it("lässt bei einem passenden Titel nur dieses Rezept stehen", () => {
    const r = filterIndexEntries(entries, "pasta");
    expect(r.map((e) => e.recipes.map((x) => x.title))).toEqual([["Rauchige Pasta"], ["Rauchige Pasta"]]);
  });
  it("Huhn zeigt nur den Eintrag Hähnchen mit allen Rezepten, nicht die anderen Zutaten", () => {
    const list = [
      { name: "Champignon", recipes: [{ id: "f", title: "Hühnerfrikassee" }] },
      { name: "Hähnchen", recipes: [{ id: "f", title: "Hühnerfrikassee" }, { id: "c", title: "Coq au Riesling" }] },
      { name: "Nudeln", recipes: [{ id: "s", title: "Hühnersuppe" }] },
    ];
    for (const q of ["huhn", "Hühnchen", "hühner", "Hähnchen"]) {
      const r = filterIndexEntries(list, q);
      expect(r.map((e) => e.name)).toEqual(["Hähnchen"]);
      expect(r[0].recipes).toHaveLength(2);
    }
  });
  it("Synonym und Tippfehler finden die Hauptzutat", () => {
    expect(filterIndexEntries(entries, "Melanzane").map((e) => e.name)).toEqual(["Aubergine"]);
    expect(filterIndexEntries(entries, "Auberine").map((e) => e.name)).toEqual(["Aubergine"]);
    expect(filterIndexEntries(entries, "Hänchen").map((e) => e.name)).toEqual(["Hähnchen"]);
  });
  it("ein Tippfehler trifft keine bloß ähnlich endenden Wörter", () => {
    expect(filterIndexEntries(entries, "Kuchen")).toEqual([]);
    expect(matchesIndexSearch("Hähnchen mit Reis", "Kuchen")).toBe(false);
  });
  it("expandSearchTerms kennt das Synonym nur für den ganzen Begriff", () => {
    expect(expandSearchTerms("Huhn")).toEqual(["Huhn", "Hähnchen"]);
    expect(expandSearchTerms("Huhn mit Reis")).toEqual(["Huhn mit Reis"]);
    expect(expandSearchTerms("  ")).toEqual([]);
  });
  it("leerer Suchtext ändert nichts, unpassender leert", () => {
    expect(filterIndexEntries(entries, "  ")).toEqual(entries);
    expect(filterIndexEntries(entries, "xyz")).toEqual([]);
    expect(matchesIndexSearch("Linsen", "")).toBe(true);
  });
});

describe("rankSimilarRecipes", () => {
  const r = (id: string, ...mainIngredients: string[]) => ({ id, title: `R${id}`, mainIngredients });

  it("Fall Melanzane: gleiche wichtigste Zutat ja, gemeinsame Nebensache nein", () => {
    const melanzane = r("m", "Aubergine", "Tomate");
    const res = rankSimilarRecipes(melanzane, [
      melanzane,
      r("pasta", "Aubergine", "Nudeln"),
      r("dal", "Linsen", "Tomate"),
      r("couscous", "Hähnchen", "Couscous", "Aubergine"),
    ]);
    expect(res.map((x) => x.id)).toEqual(["pasta"]);
  });

  it("zwei gemeinsame Hauptzutaten reichen auch ohne gleiche wichtigste und stehen vorn", () => {
    const res = rankSimilarRecipes(r("t", "Linsen", "Tomate"), [
      r("a", "Linsen", "Reis", "Nudeln"),
      r("b", "Linsen"),
      r("c", "Tomate", "linse"),
      r("d", "Tofu", "Tomate"),
    ]);
    expect(res.map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(res[0].shared).toEqual(["Tomate", "linse"]);
  });

  it("ohne Hauptzutaten gibt es nichts Ähnliches, und das Limit greift", () => {
    expect(rankSimilarRecipes(r("t"), [r("a", "Linsen")])).toEqual([]);
    const many = ["a", "b", "c"].map((id) => r(id, "Linsen"));
    expect(rankSimilarRecipes(r("t", "Linsen"), many, 2)).toHaveLength(2);
  });
});

describe("parseMainIngredients", () => {
  it("liest das Array auch mit Codeblock oder angehängter Erklärung", () => {
    expect(parseMainIngredients('["Linsen", "Salz"]')).toEqual(["Linsen"]);
    expect(parseMainIngredients('```json\n["Linsen"]\n```')).toEqual(["Linsen"]);
    expect(parseMainIngredients('["Brioche"]\n\nBegründung: Das Gericht besteht vor allem aus [Brioche].')).toEqual(["Brioche"]);
  });
  it("ergibt ohne gültiges Array nichts", () => {
    expect(parseMainIngredients("keine Ahnung")).toEqual([]);
    expect(parseMainIngredients("[kaputt]")).toEqual([]);
  });
});

describe("ingredientGroupKey", () => {
  it("entfernt Diakritika und macht groß", () => {
    expect(ingredientGroupKey("Äpfel")).toBe("A");
    expect(ingredientGroupKey("Öl")).toBe("O");
    expect(ingredientGroupKey("übrig")).toBe("U");
    expect(ingredientGroupKey("Orange")).toBe("O");
  });
  it("legt Nicht-Buchstaben unter #", () => {
    expect(ingredientGroupKey("1/2 Lauchstange")).toBe("#");
    expect(ingredientGroupKey("– 400 Gramm Linsen")).toBe("#");
    expect(ingredientGroupKey("2 Eier")).toBe("#");
    expect(ingredientGroupKey("")).toBe("#");
  });
});

describe("groupIngredientIndex", () => {
  const e = (name: string) => ({ name });
  const names = [
    "Orange", "1/2 Lauchstange", "Ölspray", "Zwiebel", "Äpfel", "– 400 Gramm Linsen",
    "Olivenöl", "Öl", "Ofenkartoffeln", "Überbackener Käse", "Apfelmus", "2 Eier",
  ];

  it("ergibt jeden Schlüssel genau einmal, bei jeder Eingabereihenfolge", () => {
    for (const input of [names, [...names].reverse()]) {
      const keys = groupIngredientIndex(input.map(e)).map((g) => g.letter);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toEqual(["A", "O", "U", "Z", "#"]);
    }
  });

  it("Beispiel aus Produktion: Ofenkartoffeln, Öl, Olivenöl, Ölspray, Orange stehen unter genau einer Gruppe O", () => {
    const o = groupIngredientIndex(
      ["Ofenkartoffeln", "Öl", "Olivenöl", "Ölspray", "Orange"].map(e)
    );
    expect(o.map((g) => g.letter)).toEqual(["O"]);
    expect(o[0].entries).toHaveLength(5);
  });

  it("sammelt Ziffer, Strich und Bruch unter # am Ende", () => {
    const g = groupIngredientIndex(names.map(e));
    const last = g[g.length - 1];
    expect(last.letter).toBe("#");
    expect(last.entries.map((x) => x.name).sort()).toEqual(
      ["1/2 Lauchstange", "2 Eier", "– 400 Gramm Linsen"].sort()
    );
  });

  it("buildIngredientIndex liefert eine Reihenfolge, die ohne Gruppenwechsel-Dubletten gruppierbar ist", () => {
    const index = buildIngredientIndex([
      {
        id: "r1",
        title: "R",
        mainIngredients: ["Orange", "Ölspray", "Olivenöl", "Öl", "Ofenkartoffeln", "1/2 Lauchstange", "Apfel"],
      },
    ]);
    const keys = index.map((x) => ingredientGroupKey(x.name));
    expect(keys).toEqual(["A", "O", "O", "O", "O", "O", "#"]);
  });
});

describe("searchKochbuch (Seite und Agenten-Suche, #159)", () => {
  const flags = { proteinRich: null, fiberRich: null, quick: null, notCookedRecently: true, vegetarian: null, vegan: null, inSeason: null };
  const data = {
    recipes: [
      { id: "coq", ...flags, proteinRich: true, quick: false },
      { id: "curry", ...flags, proteinRich: true, quick: true },
      { id: "pasta", ...flags, quick: true },
      { id: "neu", ...flags, quick: true },
    ],
    index: [
      { name: "Aubergine", recipes: [{ id: "pasta", title: "Rauchige Pasta" }] },
      { name: "Hähnchen", recipes: [{ id: "coq", title: "Coq au Riesling" }, { id: "curry", title: "Hähnchen-Curry" }] },
      { name: "Nudeln", recipes: [{ id: "pasta", title: "Rauchige Pasta" }] },
    ],
    unassigned: [{ id: "neu", title: "Neue Hühnersuppe" }],
  };

  it("ohne Suchtext und Filter: alle Rezepte, jedes einmal, nicht eingeordnete am Ende", () => {
    expect(searchKochbuch(data, "", []).recipeIds).toEqual(["pasta", "coq", "curry", "neu"]);
  });

  it("Huhn findet den Eintrag Hähnchen über das Synonym, nicht eingeordnete über den Titel", () => {
    const r = searchKochbuch(data, "Huhn", []);
    expect(r.index.map((e) => e.name)).toEqual(["Hähnchen"]);
    expect(r.unassigned.map((x) => x.id)).toEqual(["neu"]);
    expect(r.recipeIds).toEqual(["coq", "curry", "neu"]);
  });

  it("Filter wirken zusammen, unbekannt zählt nicht als ja", () => {
    expect(searchKochbuch(data, "", ["proteinRich"]).recipeIds).toEqual(["coq", "curry"]);
    expect(searchKochbuch(data, "", ["proteinRich", "quick"]).recipeIds).toEqual(["curry"]);
    expect(searchKochbuch(data, "", ["fiberRich"]).recipeIds).toEqual([]);
  });

  it("Filter und Suchtext zusammen, nicht eingeordnete über den Titel", () => {
    expect(searchKochbuch(data, "Huhn", ["proteinRich"]).recipeIds).toEqual(["coq", "curry"]);
    expect(searchKochbuch(data, "suppe", ["quick"]).recipeIds).toEqual(["neu"]);
  });

  it("Küche, vegetarisch und Saison (#157): nur ja zählt, ohne Urteil fällt heraus", () => {
    const profiled = {
      ...data,
      recipes: [
        { id: "coq", ...flags, cuisine: "französisch", vegetarian: false, vegan: false, inSeason: true },
        { id: "curry", ...flags, cuisine: "indisch", vegetarian: true, vegan: true, inSeason: null },
        { id: "pasta", ...flags, cuisine: "italienisch", vegetarian: true, vegan: false, inSeason: false },
        { id: "neu", ...flags },
      ],
    };
    expect(searchKochbuch(profiled, "", ["vegetarian"]).recipeIds).toEqual(["pasta", "curry"]);
    expect(searchKochbuch(profiled, "", ["vegan"]).recipeIds).toEqual(["curry"]);
    expect(searchKochbuch(profiled, "", ["inSeason"]).recipeIds).toEqual(["coq"]);
    expect(searchKochbuch(profiled, "", [], "indisch").recipeIds).toEqual(["curry"]);
    expect(searchKochbuch(profiled, "", ["vegetarian"], "italienisch").recipeIds).toEqual(["pasta"]);
    expect(searchKochbuch(profiled, "", ["vegan"], "italienisch").recipeIds).toEqual([]);
    expect(searchKochbuch(profiled, "", [], "deutsch").recipeIds).toEqual([]);
  });
});

describe("Mehrwort-Suche, erst ganz, dann wortweise (#314)", () => {
  const flags = { proteinRich: null, fiberRich: null, quick: null, notCookedRecently: true, vegetarian: null, vegan: null, inSeason: null };
  const data = {
    recipes: [
      { id: "caesar", ...flags },
      { id: "linsen", ...flags },
    ],
    index: [{ name: "Römersalat", recipes: [{ id: "caesar", title: "Caesar Salad" }] }],
    unassigned: [{ id: "linsen", title: "Rote Linsensuppe" }],
  };

  it("Caesar-Salat findet Caesar Salad (Tippfehler im zweiten Wort)", () => {
    expect(searchKochbuch(data, "Caesar-Salat", []).recipeIds).toEqual(["caesar"]);
    expect(searchKochbuch(data, "Caesar Salat", []).recipeIds).toEqual(["caesar"]);
  });

  it("ein Wort, das nirgends passt, lässt die Suche leer", () => {
    expect(searchKochbuch(data, "Caesar-Pizza", []).recipeIds).toEqual([]);
    expect(filterIndexEntries(data.index, "Caesar-Pizza")).toEqual([]);
  });

  it("filterIndexEntries findet Caesar-Salat ebenfalls", () => {
    expect(filterIndexEntries(data.index, "Caesar-Salat").map((e) => e.name)).toEqual(["Römersalat"]);
  });

  it("wortweise greift auch für nicht eingeordnete Rezepte", () => {
    expect(searchKochbuch(data, "Rote-Linsensuppen", []).recipeIds).toEqual(["linsen"]);
  });

  it("findet die Gesamtsuche etwas (Hauptzutat), bleibt es dabei", () => {
    const r = searchKochbuch(data, "Römersalat", []);
    expect(r.index.map((e) => e.name)).toEqual(["Römersalat"]);
    expect(r.unassigned).toEqual([]);
  });
});

describe("totalMinutes", () => {
  it("addiert Vorbereiten und Kochen, fehlt eins, ist die Summe unbekannt", () => {
    expect(totalMinutes(10, 20)).toBe(30);
    expect(totalMinutes(0, 0)).toBe(0);
    expect(totalMinutes(10, null)).toBeNull();
    expect(totalMinutes(null, null)).toBeNull();
  });
});

describe("Suche mit MiniSearch: alle Wörter, Füllwörter, kurze Wörter, Relevanz (#316)", () => {
  const flags = { proteinRich: null, fiberRich: null, quick: null, notCookedRecently: true, vegetarian: null, vegan: null, inSeason: null };
  const titles = {
    lachs: "Lachs auf Reis",
    linsen: "Rote Linsensuppe",
    reis: "Reispfanne mit Gemüse",
    ei: "Ei im Glas",
    reisbrei: "Milchreis",
    salat: "Rote Bete Salat",
  };
  const ids = Object.keys(titles) as (keyof typeof titles)[];
  const data = {
    recipes: ids.map((id) => ({ id, ...flags })),
    index: [] as { name: string; recipes: { id: string; title: string }[] }[],
    unassigned: ids.map((id) => ({ id, title: titles[id] })),
  };

  it("Rote Salad trifft Rote Linsensuppe nicht mehr, nur Rote Bete Salat", () => {
    expect(searchKochbuch(data, "Rote Salad", []).recipeIds).toEqual(["salat"]);
    expect(searchKochbuch(data, "Rote Pizza", []).recipeIds).toEqual([]);
  });

  it("alle Wörter müssen passen", () => {
    expect(searchKochbuch(data, "Rote Linsen", []).recipeIds).toEqual(["linsen"]);
    expect(searchKochbuch(data, "Lachs Linsen", []).recipeIds).toEqual([]);
  });

  it("Füllwörter fallen weg: Lachs mit Reis findet Lachs auf Reis", () => {
    expect(searchKochbuch(data, "Lachs mit Reis", []).recipeIds).toEqual(["lachs"]);
    expect(searchKochbuch(data, "Lachs und Reis", []).recipeIds).toEqual(["lachs"]);
  });

  it("einzelnes n oder ei liefert nicht alles", () => {
    expect(searchKochbuch(data, "n", []).recipeIds).toEqual([]);
    expect(searchKochbuch(data, "ei", []).recipeIds).toEqual(["ei"]);
    expect(matchesIndexSearch("Reispfanne", "ei")).toBe(false);
  });

  it("ein kurzes Wort neben einem langen engt nicht ein", () => {
    expect(searchKochbuch(data, "Reis in", []).recipeIds).toEqual(searchKochbuch(data, "Reis", []).recipeIds);
  });

  it("findet mitten im Wort und mit Tippfehler", () => {
    expect(searchKochbuch(data, "suppe", []).recipeIds).toEqual(["linsen"]);
    expect(searchKochbuch(data, "Linsensupe", []).recipeIds).toEqual(["linsen"]);
  });

  it("liefert die Relevanz je Rezept, ohne Suchtext leer", () => {
    expect(searchKochbuch(data, "", []).relevance.size).toBe(0);
    const r = searchKochbuch(data, "Reis", []);
    expect(r.relevance.size).toBe(r.recipeIds.length);
    // Das ganze Wort "Reis" schlägt Wörter, die nur mit "Reis" beginnen oder es enthalten.
    expect(r.relevance.get("lachs")!).toBeGreaterThan(r.relevance.get("reisbrei")!);
  });
});
