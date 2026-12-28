import { describe, it, expect, vi, afterEach } from "vitest";
import {
  importUnit,
  mergeImportIngredients,
  markUnnamed,
  gapsOf,
  patchGap,
  withoutOmitted,
  restoreOmitted,
  isOpen,
  textHasUnit,
  type PreviewIngredient,
} from "@/lib/import-ingredients";
import { readAmount } from "@/lib/read-amount";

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
    // null is no ingredient, but it must not vanish: it is a row to fill in.
    expect(r.ingredients).toStrictEqual([{ name: "Mehl", amount: 1.5 }, { name: "", gap: 0, askName: true }]);
    expect(r.components.map((c) => c.ingredients)).toStrictEqual([
      [{ name: "Mehl" }, { name: "", gap: 0, askName: true }, { name: "Ei", amount: 2 }],
      [],
    ]);
  });

  it("übernimmt den Namen aus der Komponente, wenn genau einer passt", () => {
    const flat = [{ amount: 2, unit: "el" }];
    const one = mark({ ingredients: flat, components: [part("A", { name: "Öl", amount: 2, unit: "EL" })] });
    expect(one.ingredients[0]).toMatchObject({ name: "Öl", adopted: true, askName: true });
    expect(gapsOf(one).filter(isOpen)).toEqual([]);
    expect(one.components[0].ingredients[0].gap).toBeUndefined();
    expect(gapsOf(one)[0].componentName).toBe("A");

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

  it("rät keinen Namen ohne Menge oder bei zwei Einträgen auf einer Seite", () => {
    const noAmount = mark({ ingredients: [{ unit: "el" }], components: [part("A", { name: "Öl", unit: "el" })] });
    expect(noAmount.ingredients[0].name).toBe("");

    const flour = mark({
      ingredients: [{ name: "Mehl", amount: 200, unit: "g" }, { amount: 200, unit: "g" }],
      components: [part("A", { name: "Weizenmehl", amount: 200, unit: "g" })],
    });
    expect(flour.ingredients[1]).toMatchObject({ name: "", askName: true });
  });

  it("eine nur in der Komponente benannte Zutat kommt in die flache Liste", () => {
    const r = mark({ ingredients: [{ name: "Mehl" }], components: [part("A", { amount: 3 })] });
    expect(withoutOmitted(r).ingredients).toHaveLength(1);
    expect(withoutOmitted(patchGap(r, 0, { name: "Ei" })).ingredients.map((i) => i.name)).toEqual(["Mehl", "Ei"]);
  });

  const duplicates: Array<[string, unknown, Array<[string, number]>]> = [
    [
      "Mehl",
      {
        ingredients: [{ name: "Mehl", amount: 200, unit: "g" }],
        components: [part("A", { amount: 200, unit: "g" }), part("B")],
      },
      [["Mehl", 200]],
    ],
    [
      "Öl",
      {
        ingredients: [{ name: "Öl", amount: 4, unit: "el" }],
        components: [part("A", { amount: 2, unit: "el" }), part("B", { amount: 2, unit: "el" })],
      },
      [["Öl", 4]],
    ],
  ];
  it.each(duplicates)("%s steht schon in der Liste und kommt kein zweites Mal dazu", (name, recipe, expected) => {
    let r = mark(recipe);
    for (const g of gapsOf(r)) r = patchGap(r, g.gap, { name: ` ${name.toUpperCase()} ` });
    const sent = withoutOmitted(r).ingredients;
    // Single import sends the list as it is, the menu import merges it.
    expect(sent).toHaveLength(1);
    expect(
      mergeImportIngredients([sent as Array<{ name: string }>]).map((i) => [i.name, i.amount])
    ).toEqual(expected);
  });

  it.each([
    [3, 3], ["2", 2], ["1,5", 1.5], ["1.5", 1.5], ["0,125", 0.125], ["1/2", 0.5], ["½", 0.5],
    ["1 1/2", 1.5], ["1½", 1.5], ["¾", 0.75],
    ["2-3", undefined], ["ca. 200", undefined], ["200 g", undefined], ["1.000", undefined],
    ["1,000", undefined], ["1.000,5", undefined], ["1/0", undefined], ["1 3/2", undefined],
    ["", undefined], [-1, undefined],
  ])("liest %j als %s", (text, amount) => {
    expect(readAmount(text)).toBe(amount);
  });

  it.each(["2-3", "ca. 200", "200 g", "1.000", "1.000,5", "etwas"])("fragt nach der Menge bei %j", (text) => {
    const r = mark({
      ingredients: [{ name: "Mehl", amount: text, unit: "g" }],
      components: [part("A", { name: "Mehl", amount: text, unit: "g" })],
    });
    expect(gapsOf(r).filter(isOpen)).toHaveLength(1);
    expect(r.ingredients[0]).toMatchObject({ amountText: text });
    expect(r.ingredients[0].amount).toBeUndefined();

    const gap = r.ingredients[0].gap!;
    expect(gapsOf(patchGap(r, gap, { amountInput: "2-" })).filter(isOpen)).toHaveLength(1);
    const filled = patchGap(r, gap, { amountInput: "250" });
    expect(gapsOf(filled).filter(isOpen)).toEqual([]);
    expect(withoutOmitted(filled).ingredients).toStrictEqual([{ name: "Mehl", amount: 250, unit: "g" }]);
    expect(withoutOmitted(filled).components[0].ingredients).toStrictEqual([{ name: "Mehl", amount: 250, unit: "g" }]);
    expect(withoutOmitted(patchGap(r, gap, { omitted: true })).ingredients).toEqual([]);
  });

  // #417: flat list and components say different things about one name.
  const el = (name: string, amount?: number) => ({ name, amount, unit: "g" });
  it.each([
    ["mit anderer Menge", [el("Mehl", 200)], [[el("Mehl", 200), el("", 50)]], [200, 50]],
    ["schon gedeckt", [el("Mehl", 200)], [[el("", 200)]], [200]],
    ["gedeckt über zwei Komponenten", [el("Mehl", 400)], [[el("", 200)], [el("", 200)]], [400]],
    ["nur so weit wie nötig", [el("Mehl", 400)], [[el("", 200)], [el("", 200)], [el("", 200)]], [400, 200]],
  ])("Zutat aus der Komponente, %s", (_, flat, comps, expected) => {
    let r = mark({ ingredients: flat, components: comps.map((c, n) => part(`K${n}`, ...c)) });
    for (const g of gapsOf(r)) r = patchGap(r, g.gap, { name: "Mehl" });
    expect(withoutOmitted(r).ingredients.map((i) => i.amount)).toEqual(expected);
  });

  it("eine andere Einheit deckt nicht", () => {
    let r = mark({ ingredients: [el("Milch", 500)], components: [part("A", { amount: 1, unit: "l" })] });
    r = patchGap(r, gapsOf(r)[0].gap, { name: "Milch" });
    expect(withoutOmitted(r).ingredients.map((i) => i.unit)).toEqual(["g", "l"]);
  });

  it.each([{ name: "Butter" }, { omitted: true }])("ein falsch geratener Name lässt die Komponente in Ruhe (%j)", (patch) => {
    const r = mark({
      ingredients: [{ amount: 200, unit: "g" }],
      components: [part("Teig", { name: "Weizenmehl", amount: 200, unit: "g" })],
    });
    const sent = withoutOmitted(patchGap(r, r.ingredients[0].gap!, patch));
    expect(sent.components[0].ingredients).toEqual([{ name: "Weizenmehl", amount: 200, unit: "g" }]);
    expect(sent.ingredients.map((i) => i.name)).toEqual("name" in patch ? ["Butter"] : []);
  });

  it.each([
    ["200 g", "g", true], ["200g", "g", true], ["2 Tbsp", "el", true], ["ca. 200", "g", false], ["2-3", "stueck", false],
  ])("nennt %j die Einheit %s schon: %s", (text, unit, said) => {
    expect(textHasUnit(text, unit)).toBe(said);
  });

  it("eine fehlende Menge bleibt, wie sie war", () => {
    const r = mark({ ingredients: [{ name: "Salz" }, { name: "Ei", amount: null }] });
    expect(r.ingredients).toStrictEqual([{ name: "Salz" }, { name: "Ei" }]);
  });

  it("offene Menge und übernommener Name überstehen das Übersetzen", () => {
    const before = mark({
      ingredients: [{ name: "Mehl", amount: "2-3" }, { amount: 2, unit: "el" }],
      components: [part("A", { name: "Mehl", amount: "2-3" }, { name: "Öl", amount: 2, unit: "el" })],
    });
    const after = restoreOmitted(
      before,
      mark({ ingredients: [{ name: "Flour" }, { name: "Oil", amount: 2, unit: "el" }], components: [part("A", { name: "Flour" }, { name: "Oil", amount: 2, unit: "el" })] })
    );
    expect(after.ingredients[0]).toMatchObject({ name: "Flour", amountText: "2-3" });
    expect(after.ingredients[1]).toMatchObject({ name: "Oil", adopted: true, askName: true });
    const filled = patchGap(after, after.ingredients[0].gap!, { amountInput: "3" });
    expect(filled.components[0].ingredients[0].amount).toBe(3);
  });

  it("verträgt {} an Stelle einer Liste", () => {
    expect(mark({ ingredients: {}, components: {} }).ingredients).toEqual([]);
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
