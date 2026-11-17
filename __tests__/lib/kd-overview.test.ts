import { describe, it, expect } from "vitest";
import { buildOverviewParts, layoutOverview, stepSummary, type OverviewRecipeInput, type OverviewPart } from "@/lib/kd-overview";

const flat: OverviewRecipeInput = {
  servings: 4,
  instructions: ["a", "b", "c"],
  components: null,
  ingredients: [
    { amount: "250", unit: "g", ingredient: { name: "Mehl" } },
    { amount: "3", unit: "stueck", ingredient: { name: "Eier" } },
    { amount: "1", unit: "prise", ingredient: { name: "Salz" } },
  ],
};

const multi: OverviewRecipeInput = {
  servings: 4,
  instructions: [],
  ingredients: [],
  components: [
    { name: "Risotto", emoji: "🍚", ingredients: [{ name: "Reis", amount: 300, unit: "g" }, { name: "Salz, Pfeffer" }], instructions: ["1", "2"] },
    { name: "Kürbis", ingredients: [{ name: "Hokkaido", amount: 600, unit: "g" }], instructions: ["3"] },
    { name: "Leer", ingredients: [], instructions: [] },
  ],
};

describe("buildOverviewParts", () => {
  it("rechnet ein Rezept ohne Komponenten um, eine Liste ohne Namen", () => {
    const parts = buildOverviewParts(flat, 8, "de");
    expect(parts).toHaveLength(1);
    expect(parts[0].name).toBe("");
    expect(parts[0].ingredients).toEqual([
      { name: "Mehl", amount: "500", unit: "g" },
      { name: "Eier", amount: "6", unit: "stueck" },
      { name: "Salz", amount: "1", unit: "prise" },
    ]);
  });

  it("trennt nach Teilen, ignoriert Teile ohne Zutaten, lässt Mengen ohne Zahl stehen", () => {
    const parts = buildOverviewParts(multi, 2, "de");
    expect(parts.map((p) => p.name)).toEqual(["Risotto", "Kürbis"]);
    expect(parts[0].emoji).toBe("🍚");
    expect(parts[0].ingredients).toEqual([
      { name: "Reis", amount: "150", unit: "g" },
      { name: "Salz, Pfeffer", amount: "", unit: "" },
    ]);
    expect(parts[1].ingredients[0]).toEqual({ name: "Hokkaido", amount: "300", unit: "g" });
  });

  it("nimmt die flache Liste, wenn nur ein Teil Zutaten hat", () => {
    const one: OverviewRecipeInput = { ...flat, components: [{ name: "Nur", ingredients: [{ name: "X", amount: 1 }], instructions: [] }] };
    expect(buildOverviewParts(one, 4)[0].ingredients.map((i) => i.name)).toEqual(["Mehl", "Eier", "Salz"]);
  });

  it("formatiert mit der Locale", () => {
    expect(buildOverviewParts({ ...flat, servings: 4 }, 6, "de")[0].ingredients[0].amount).toBe("375");
    expect(buildOverviewParts({ ...flat, ingredients: [{ amount: "1", unit: "l", ingredient: { name: "Milch" } }] }, 6, "en")[0].ingredients[0].amount).toBe("1.5");
    expect(buildOverviewParts({ ...flat, ingredients: [{ amount: "1", unit: "l", ingredient: { name: "Milch" } }] }, 6, "de")[0].ingredients[0].amount).toBe("1,5");
  });
});

function part(name: string, n: number): OverviewPart {
  return { name, ingredients: Array.from({ length: n }, (_, i) => ({ name: `${name || "Z"}${i + 1}`, amount: "1", unit: "g" })) };
}

describe("layoutOverview", () => {
  it("füllt zwei Spalten, alles passt", () => {
    const l = layoutOverview([part("", 14)]);
    expect(l.columns[0]).toHaveLength(10);
    expect(l.columns[1]).toHaveLength(4);
    expect(l.hidden).toBe(0);
  });

  it("genau 20 Zutaten passen ohne Rest", () => {
    const l = layoutOverview([part("", 20)]);
    expect(l.hidden).toBe(0);
    expect(l.columns[1]).toHaveLength(10);
  });

  it("zu viele: letzte Zeile der zweiten Spalte bleibt frei, Rest wird gezählt", () => {
    const l = layoutOverview([part("", 25)]);
    expect(l.columns[0]).toHaveLength(10);
    expect(l.columns[1]).toHaveLength(9);
    expect(l.hidden).toBe(6);
  });

  it("setzt Überschriften vor ihre Zutaten und lässt keine am Spaltenende allein", () => {
    const l = layoutOverview([part("A", 9), part("B", 3)]);
    // Spalte 1: Überschrift A + 9 Zutaten = 10 Zeilen; B beginnt oben in Spalte 2.
    expect(l.columns[0]).toHaveLength(10);
    expect(l.columns[1][0]).toMatchObject({ kind: "heading", name: "B" });
    const l2 = layoutOverview([part("A", 8), part("B", 3)]);
    expect(l2.columns[0]).toHaveLength(9);
    expect(l2.columns[1][0]).toMatchObject({ kind: "heading", name: "B" });
  });

  it("zählt Überschriften nicht als versteckte Zutaten", () => {
    const l = layoutOverview([part("A", 12), part("B", 12)]);
    const shown = [...l.columns[0], ...l.columns[1]].filter((r) => r.kind === "ingredient").length;
    expect(shown + l.hidden).toBe(24);
  });
});

describe("stepSummary", () => {
  it("zählt Schritte und Teile", () => {
    expect(stepSummary(multi)).toEqual({ steps: 3, parts: 2 });
    expect(stepSummary(flat)).toEqual({ steps: 3, parts: 1 });
  });
});
