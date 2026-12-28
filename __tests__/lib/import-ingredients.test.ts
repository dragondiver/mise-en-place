import { describe, it, expect, vi, afterEach } from "vitest";
import {
  importUnit,
  mergeImportIngredients,
  markUnnamed,
  gapsOf,
  patchGap,
  withoutOmitted,
  restoreOmitted,
  type PreviewIngredient,
} from "@/lib/import-ingredients";

afterEach(() => vi.restoreAllMocks());

describe("importUnit", () => {
  it("kennt Aliase", () => {
    expect(importUnit("Tbsp")).toBe("el");
  });
  it("ohne Einheit: stueck, ohne Warnung", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(importUnit(undefined)).toBe("stueck");
    expect(importUnit("")).toBe("stueck");
    expect(warn).not.toHaveBeenCalled();
  });
  it("unbekannte Einheit: stueck mit Warnung", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(importUnit("cup")).toBe("stueck");
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("mergeImportIngredients", () => {
  it("addiert gleiche Zutat in gleicher Einheit statt eine Menge zu verwerfen", () => {
    const r = mergeImportIngredients([
      [{ name: "Mehl", amount: 200, unit: "g" }],
      [{ name: "mehl", amount: 100, unit: "g" }],
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: "Mehl", amount: 300, unit: "g" });
  });
  it("rechnet g und kg zusammen", () => {
    const r = mergeImportIngredients([
      [{ name: "Zucker", amount: 800, unit: "g" }],
      [{ name: "Zucker", amount: 0.5, unit: "kg" }],
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ amount: 1.3, unit: "kg" });
  });
  it("gleiche Zutat mit unvereinbarer Einheit bleibt getrennt", () => {
    const r = mergeImportIngredients([
      [{ name: "Butter", amount: 100, unit: "g" }],
      [{ name: "Butter", amount: 2, unit: "el" }],
    ]);
    expect(r).toHaveLength(2);
  });
  it("leere Eingabe gibt leere Liste", () => {
    expect(mergeImportIngredients([[], []])).toEqual([]);
  });
});

describe("Zutaten ohne Name (#408)", () => {
  const nameless = { amount: 2, unit: "el" } as PreviewIngredient;

  it("mergeImportIngredients wirft bei fehlendem Namen nicht", () => {
    expect(() => mergeImportIngredients([[nameless]])).not.toThrow();
  });

  const recipe = () =>
    markUnnamed<{ ingredients: PreviewIngredient[]; components: Array<{ name: string; ingredients: PreviewIngredient[] }> }>({
      ingredients: [nameless, { ...nameless }],
      components: [
        { name: "A", ingredients: [nameless] },
        { name: "B", ingredients: [nameless, { name: "", amount: 7 }] },
      ],
    });

  it("jede Komponentenzeile bekommt ihre eigene flache Zeile, Übriges bleibt einzeln", () => {
    const r = recipe();
    expect(r.components.map((c) => c.ingredients.map((i) => i.gap))).toEqual([[0], [1, 2]]);
    expect(gapsOf(r).map((g) => [g.componentName, g.componentOnly, g.ambiguous])).toEqual([
      ["A", false, true],
      ["B", false, true],
      ["B", true, false],
    ]);
  });

  it("Name und Weglassen gelten für Liste und Komponente", () => {
    const sent = withoutOmitted(patchGap(patchGap(patchGap(recipe(), 0, { name: " Öl " }), 1, { omitted: true }), 2, { omitted: true }));
    expect(sent.ingredients).toEqual([{ name: "Öl", amount: 2, unit: "el" }]);
    expect(sent.components.map((c) => c.ingredients.map((i) => i.name))).toEqual([["Öl"], []]);
  });
});

type Recipe = {
  ingredients: PreviewIngredient[];
  components: Array<{ name: string; ingredients: PreviewIngredient[]; instructions?: string[] }>;
};
const mark = (r: unknown) => markUnnamed(r as Recipe);
const part = (name: string, ...ingredients: unknown[]) => ({ name, ingredients: ingredients as PreviewIngredient[] });

describe("Vorschau: Zuordnung und Aufräumen (#408)", () => {
  it("vergleicht die Einheit, auch in anderer Schreibweise", () => {
    const r = mark({
      ingredients: [{ amount: 2, unit: "EL" }, { amount: 2, unit: "g" }],
      components: [part("A", { amount: 2, unit: "g" }), part("B", { amount: 2, unit: "el" })],
    });
    expect(r.components.map((c) => c.ingredients[0].gap)).toEqual([1, 0]);
  });

  it("räumt null, Zahlen als Text und fehlende Felder auf", () => {
    const r = mark({
      ingredients: [{ name: "Mehl", amount: "1,5", unit: null }, null],
      components: [
        part("A", { name: "Mehl", amount: null, unit: null }, null, { name: "Ei", amount: "2" }),
        { name: "B" },
        null,
      ],
    });
    expect(r.ingredients).toStrictEqual([{ name: "Mehl", amount: 1.5 }]);
    expect(r.components.map((c) => c.ingredients)).toStrictEqual([[{ name: "Mehl" }, { name: "Ei", amount: 2 }], []]);
  });

  it("übernimmt den Namen aus der Komponente, wenn genau einer passt", () => {
    const flat = [{ amount: 2, unit: "el" }];
    const one = mark({ ingredients: flat, components: [part("A", { name: "Öl", amount: 2, unit: "EL" })] });
    expect(one.ingredients[0]).toMatchObject({ name: "Öl" });
    expect(gapsOf(one)).toEqual([]);

    const two = mark({
      ingredients: flat,
      components: [part("A", { name: "Öl", amount: 2, unit: "el" }, { name: "Essig", amount: 2, unit: "el" })],
    });
    expect(gapsOf(two)).toHaveLength(1);

    const listed = mark({
      ingredients: [{ name: "öl", amount: 2, unit: "el" }, ...flat],
      components: [part("A", { name: "Öl", amount: 2, unit: "el" })],
    });
    expect(gapsOf(listed)).toHaveLength(1);
  });

  it("eine nur in der Komponente benannte Zutat kommt in die flache Liste", () => {
    const r = mark({ ingredients: [{ name: "Mehl" }], components: [part("A", { amount: 3 })] });
    expect(withoutOmitted(r).ingredients).toHaveLength(1);
    expect(withoutOmitted(patchGap(r, 0, { name: "Ei" })).ingredients.map((i) => i.name)).toEqual(["Mehl", "Ei"]);
  });

  it("nach dem Übersetzen steht Weggelassenes wieder an seinem Platz", () => {
    const before = patchGap(
      mark({ ingredients: [{ amount: 1 }, { name: "Mehl" }], components: [part("A", { amount: 1 })] }),
      0,
      { omitted: true }
    );
    const after = restoreOmitted(before, mark({ ingredients: [{ name: "Flour" }], components: [part("A")] }));
    expect(after.ingredients.map((i) => [i.name, i.omitted ?? false])).toEqual([["", true], ["Flour", false]]);
    const back = patchGap(after, after.ingredients[0].gap!, { omitted: false, name: "Salt" });
    expect(back.components[0].ingredients).toMatchObject([{ name: "Salt" }]);
  });
});
