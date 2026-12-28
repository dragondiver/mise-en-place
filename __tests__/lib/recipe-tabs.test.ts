import { describe, it, expect } from "vitest";
import { buildRecipeTabs, otherIngredients } from "@/lib/recipe-tabs";
import { buildCookView } from "@/lib/cook-view";
import { buildOverviewParts } from "@/lib/kd-overview";

const row = (name: string, amount = "1", unit = "g") => ({ amount, unit, ingredient: { name } });
const comp = (name: string, ...ingredients: Array<[string, number?, string?]>) => ({
  name,
  ingredients: ingredients.map(([n, amount, unit]) => ({ name: n, amount, unit })),
  instructions: [`${name} kochen`],
});
const names = (rows: ReturnType<typeof row>[]) => rows.map((r) => r.ingredient.name);

describe("otherIngredients", () => {
  it("liefert, was in keiner Komponente steht, in Rezeptreihenfolge", () => {
    const flat = [row("Mehl"), row("Salz"), row("Ei"), row("Öl")];
    expect(names(otherIngredients(flat, [comp("A", ["Mehl"]), comp("B", ["Ei"])]))).toEqual(["Salz", "Öl"]);
  });

  it("vergleicht Namen ohne Rücksicht auf Groß-/Kleinschreibung und Leerzeichen", () => {
    expect(otherIngredients([row("Rote Zwiebel")], [comp("A", [" rote  zwiebel "])])).toEqual([]);
  });

  it("zeigt die zweite Zeile derselben Zutat, wenn die Komponenten nur eine nennen", () => {
    const flat = [row("Butter", "100"), row("Butter", "50")];
    expect(otherIngredients(flat, [comp("A", ["Butter", 50, "g"]), comp("B", ["Mehl"])])).toEqual([flat[0]]);
  });

  it("zeigt nichts doppelt, wenn zwei Komponenten die zwei Zeilen nennen", () => {
    const flat = [row("Butter", "100"), row("Butter", "50")];
    expect(otherIngredients(flat, [comp("A", ["Butter", 100, "g"]), comp("B", ["Butter", 50, "g"])])).toEqual([]);
  });

  it("gilt als gedeckt, wenn eine Komponente die ganze Menge in einem Eintrag nennt", () => {
    const flat = [row("Butter", "100"), row("Butter", "50")];
    expect(otherIngredients(flat, [comp("A", ["Butter", 150, "g"])])).toEqual([]);
  });

  it.each<[string, Array<[string, string]>, [number, string]]>([
    ["kg und g", [["1", "kg"], ["200", "g"]], [1200, "g"]],
    ["l und ml", [["1", "l"], ["250", "ml"]], [1.25, "l"]],
    ["EL, TL und ml", [["1", "el"], ["2", "tl"]], [25, "ml"]],
    // 1.005 * 1000 is 1004.9999999999999
    ["Nachkommastellen", [["1005", "g"], ["0.2", "kg"]], [1.205, "kg"]],
  ])("compares the total across %s (#411)", (_name, lines, [amount, unit]) => {
    const flat = lines.map(([a, u]) => row("Mehl", a, u));
    expect(otherIngredients(flat, [comp("A", ["Mehl", amount, unit])])).toEqual([]);
  });

  it("does not add up weight and volume, or too small an amount (#411)", () => {
    const flat = [row("Mehl", "1", "kg"), row("Mehl", "200", "g")];
    expect(otherIngredients(flat, [comp("A", ["Mehl", 1200, "ml"])])).toHaveLength(1);
    expect(otherIngredients(flat, [comp("A", ["Mehl", 1100, "g"])])).toHaveLength(1);
  });

  it("stört sich nicht an einer zusammengezählten Zeile, die in zwei Komponenten steht (Menü-Import)", () => {
    expect(otherIngredients([row("Salz", "2", "prise")], [comp("A", ["Salz", 1, "Prise"]), comp("B", ["Salz", 1, "Prise"])])).toEqual([]);
  });
});

describe("Reiter", () => {
  const recipe = {
    servings: 2,
    instructions: ["alles"],
    ingredients: [row("Reis", "200"), row("Joghurt", "100"), row("Limette", "0.25", "stueck")],
    components: [comp("Reis", ["Reis", 200, "g"]), comp("Raita", ["Joghurt", 100, "g"])],
  };

  it("hängt den Reiter mit den übrigen Zutaten an", () => {
    const tabs = buildRecipeTabs(recipe.ingredients, recipe.components, "Weitere Zutaten");
    expect(tabs.map((t) => t.name)).toEqual(["Reis", "Raita", "Weitere Zutaten"]);
    expect(tabs[2].ingredients).toEqual([{ name: "Limette", amount: 0.25, unit: "stueck" }]);
  });

  it("lässt die Komponenten, wie sie sind, wenn nichts fehlt", () => {
    expect(buildRecipeTabs(recipe.ingredients.slice(0, 2), recipe.components, "x")).toBe(recipe.components);
  });

  it("Koch-Ansicht: die übrigen stehen neben den Reitern, deren Zutaten bleiben gleich", () => {
    const view = buildCookView(recipe, "de");
    expect(view.tabs.map((t) => t.ingredients.map((i) => i.name))).toEqual([["Reis"], ["Joghurt"]]);
    expect(view.others).toEqual([{ name: "Limette", amount: "0,25", unit: "stueck" }]);
  });

  it("Koch-Ansicht: auch Zutaten einer Komponente ohne Schritte gehen nicht verloren", () => {
    const components = [...recipe.components, { ...comp("Deko", ["Limette"]), instructions: [] }];
    expect(buildCookView({ ...recipe, components }).others.map((i) => i.name)).toEqual(["Limette"]);
  });

  it("Übersicht: eigener Teil, auf die Portionen umgerechnet", () => {
    const parts = buildOverviewParts(recipe, 4, "de", "Weitere Zutaten");
    expect(parts.at(-1)).toEqual({ name: "Weitere Zutaten", ingredients: [{ name: "Limette", amount: "0,5", unit: "stueck" }] });
  });
});
