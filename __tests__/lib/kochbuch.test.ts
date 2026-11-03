import { describe, it, expect } from "vitest";
import {
  isProteinRich,
  isFiberRich,
  isQuick,
  isNotCookedRecently,
  buildIngredientIndex,
  ingredientGroupKey,
  groupIngredientIndex,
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
  const ing = (id: string, name: string) => ({ ingredient: { id, name } });
  it("sortiert Zutaten alphabetisch (deutsch) und Rezepte nach Titel, ohne Dubletten", () => {
    const index = buildIngredientIndex([
      { id: "r1", title: "Zwiebelsuppe", ingredients: [ing("i1", "Zwiebel"), ing("i1", "Zwiebel"), ing("i2", "Äpfel")] },
      { id: "r2", title: "Apfelkuchen", ingredients: [ing("i2", "Äpfel"), ing("i3", "Butter")] },
    ]);
    expect(index.map((e) => e.name)).toEqual(["Äpfel", "Butter", "Zwiebel"]);
    expect(index[0].recipes.map((r) => r.title)).toEqual(["Apfelkuchen", "Zwiebelsuppe"]);
    expect(index[2].recipes).toHaveLength(1);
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
    const ing = (id: string, name: string) => ({ ingredient: { id, name } });
    const index = buildIngredientIndex([
      {
        id: "r1",
        title: "R",
        ingredients: [
          ing("1", "Orange"), ing("2", "Ölspray"), ing("3", "Olivenöl"), ing("4", "Öl"),
          ing("5", "Ofenkartoffeln"), ing("6", "1/2 Lauchstange"), ing("7", "Apfel"),
        ],
      },
    ]);
    const keys = index.map((x) => ingredientGroupKey(x.name));
    expect(keys).toEqual(["A", "O", "O", "O", "O", "O", "#"]);
  });
});
