import { describe, it, expect } from "vitest";
import {
  buildCookView,
  matchIngredientsByName,
  neededIngredients,
  sortIngredientsForStep,
  type CookRecipeInput,
} from "@/lib/cook-view";

const names = (...n: string[]) => n.map((name) => ({ name }));

describe("matchIngredientsByName", () => {
  it("findet den Namen im Schritttext, Groß/Klein egal", () => {
    const ings = names("Zwiebel", "Olivenöl", "Mehl");
    expect(matchIngredientsByName("zwiebel in OLIVENÖL dünsten", ings)).toEqual([0, 1]);
  });

  it("findet den Singular im Plural", () => {
    expect(matchIngredientsByName("Die Zwiebeln würfeln.", names("Zwiebel"))).toEqual([0]);
  });

  it("findet Namen nicht mitten in einem anderen Wort", () => {
    expect(matchIngredientsByName("Den Reis waschen.", names("Ei"))).toEqual([]);
    expect(matchIngredientsByName("Ei trennen.", names("Ei"))).toEqual([0]);
  });

  it("findet den Namen nach einer Wortgrenze wie Klammer oder Bindestrich", () => {
    expect(matchIngredientsByName("Die (Zwiebel) und Knoblauch-Zehen", names("Zwiebel", "Zehen"))).toEqual([0, 1]);
  });

  it("liefert die Treffer in Rezeptreihenfolge, nicht in Textreihenfolge", () => {
    expect(matchIngredientsByName("Salz und Mehl mischen.", names("Mehl", "Salz"))).toEqual([0, 1]);
  });

  it("ignoriert leere Namen und Schritte ohne Treffer", () => {
    expect(matchIngredientsByName("Rühren.", names("", "  ", "Mehl"))).toEqual([]);
  });

  it("zählt eine Zutat nur einmal, auch wenn sie mehrfach vorkommt", () => {
    expect(matchIngredientsByName("Butter, dann noch Butter.", names("Butter"))).toEqual([0]);
  });
});

// Bekannte Grenzen des Namensvergleichs (Stand #220). Die Tests halten fest, was
// der Code heute tut, nicht was wünschenswert wäre. mise-en-place#221 löst das
// durch die gespeicherte Zuordnung ab; dann dürfen diese Erwartungen fallen.
describe("matchIngredientsByName: bekannte Fehltreffer und Lücken", () => {
  it.each([
    ["Salz", "Die Salzkartoffeln abgießen."],
    ["Ei", "Den Eintopf umrühren."],
    ["Öl", "Die Ölsardinen abtropfen lassen."],
  ])("markiert zu viel: %s trifft ein Wort, das damit beginnt (%s)", (name, step) => {
    expect(matchIngredientsByName(step, names(name))).toEqual([0]);
  });

  it("markiert nicht: Zutat mit Komma (\"Salz, Pfeffer\") trifft \"Salz und Pfeffer\" nicht", () => {
    expect(matchIngredientsByName("Mit Salz und Pfeffer würzen.", names("Salz, Pfeffer"))).toEqual([]);
  });

  it("markiert nicht: Zutat mit Zusatz in Klammern (\"Zwiebel (rot)\") trifft \"Zwiebel\" nicht", () => {
    expect(matchIngredientsByName("Zwiebel würfeln.", names("Zwiebel (rot)"))).toEqual([]);
  });
});

describe("neededIngredients", () => {
  it("nimmt ohne gespeicherte Zuordnung den Namensvergleich", () => {
    expect(neededIngredients("Mehl sieben", names("Eier", "Mehl"))).toEqual([1]);
  });

  it("lässt eine gespeicherte Zuordnung vor den Namensvergleich", () => {
    expect(neededIngredients("Mehl sieben", names("Eier", "Mehl"), [0])).toEqual([0]);
    expect(neededIngredients("Mehl sieben", names("Eier", "Mehl"), [])).toEqual([]);
  });

  it("verwirft gespeicherte Indizes außerhalb der Liste", () => {
    expect(neededIngredients("x", names("A", "B"), [1, 5, -1])).toEqual([1]);
  });
});

describe("sortIngredientsForStep", () => {
  it("setzt benötigte nach oben und behält die Rezeptreihenfolge in beiden Gruppen", () => {
    const sorted = sortIngredientsForStep(6, [4, 1]);
    expect(sorted.map((s) => s.index)).toEqual([1, 4, 0, 2, 3, 5]);
    expect(sorted.map((s) => s.needed)).toEqual([true, true, false, false, false, false]);
  });

  it("ordnet auch ungeordnet übergebene Indizes nach Rezeptreihenfolge", () => {
    expect(sortIngredientsForStep(3, [2, 0]).map((s) => s.index)).toEqual([0, 2, 1]);
  });

  it("lässt die Reihenfolge, wenn nichts benötigt wird", () => {
    expect(sortIngredientsForStep(3, []).map((s) => s.index)).toEqual([0, 1, 2]);
  });

  it("stellt auch mehr als acht benötigte Zutaten vor die übrigen, in Rezeptreihenfolge", () => {
    const sorted = sortIngredientsForStep(12, [11, 9, 7, 5, 3, 2, 1, 0, 10, 6]);
    expect(sorted.map((s) => s.index)).toEqual([0, 1, 2, 3, 5, 6, 7, 9, 10, 11, 4, 8]);
    expect(sorted.map((s) => s.needed)).toEqual([...Array(10).fill(true), false, false]);
    // Die ersten acht Zeilen am Rand sind dann nur benötigte Zutaten.
    expect(sorted.slice(0, 8).every((s) => s.needed)).toBe(true);
  });
});

const flat: CookRecipeInput = {
  instructions: ["Mehl mischen.", "  ", "Backen."],
  components: null,
  ingredients: [{ amount: "250", unit: "g", ingredient: { name: "Mehl" } }],
};

describe("buildCookView", () => {
  it("baut ohne Komponenten einen Reiter ohne Reiterzeile", () => {
    const view = buildCookView(flat);
    expect(view.showTabs).toBe(false);
    expect(view.tabs).toHaveLength(1);
    expect(view.tabs[0].steps).toEqual(["Mehl mischen.", "Backen."]);
    expect(view.tabs[0].ingredients).toEqual([{ name: "Mehl", amount: "250", unit: "g" }]);
  });

  it("zeigt Reiter bei zwei Komponenten mit Schritten", () => {
    const view = buildCookView({
      ...flat,
      components: [
        { name: "Teig", ingredients: [{ name: "Mehl", amount: 1.5, unit: "kg" }], instructions: ["Kneten."] },
        { name: "Soße", ingredients: [{ name: "Tomate" }], instructions: ["Köcheln."] },
      ],
    });
    expect(view.showTabs).toBe(true);
    expect(view.tabs.map((t) => t.name)).toEqual(["Teig", "Soße"]);
    expect(view.tabs[0].ingredients[0]).toEqual({ name: "Mehl", amount: "1,5", unit: "kg" });
    expect(view.tabs[1].ingredients[0]).toEqual({ name: "Tomate", amount: "", unit: "" });
  });

  it("zeigt keine Reiter, wenn die Komponenten keine eigenen Schritte haben", () => {
    const view = buildCookView({
      ...flat,
      components: [
        { name: "Teig", ingredients: [], instructions: [] },
        { name: "Soße", ingredients: [], instructions: [""] },
      ],
    });
    expect(view.showTabs).toBe(false);
    expect(view.tabs[0].steps).toEqual(["Mehl mischen.", "Backen."]);
    expect(view.tabs[0].ingredients).toHaveLength(1);
  });

  it("zeigt keine Reiter, wenn nur eine Komponente Schritte hat, und nimmt die instructions", () => {
    const view = buildCookView({
      ...flat,
      components: [
        { name: "Teig", ingredients: [], instructions: ["Kneten."] },
        { name: "Soße", ingredients: [], instructions: [] },
      ],
    });
    expect(view.showTabs).toBe(false);
    expect(view.tabs[0].steps).toEqual(["Mehl mischen.", "Backen."]);
  });

  it("fällt auf die Schritte der einzigen Komponente zurück, wenn instructions leer sind", () => {
    const view = buildCookView({
      instructions: [],
      ingredients: flat.ingredients,
      components: [{ name: "Teig", ingredients: [], instructions: ["Kneten."] }],
    });
    expect(view.showTabs).toBe(false);
    expect(view.tabs[0].steps).toEqual(["Kneten."]);
  });

  it("zeigt keinen Reiter bei genau einer Komponente", () => {
    const view = buildCookView({
      ...flat,
      components: [{ name: "Teig", ingredients: [], instructions: ["Kneten."] }],
    });
    expect(view.showTabs).toBe(false);
  });
});

describe("buildCookView mit Portionen", () => {
  const recipe = {
    servings: 4,
    instructions: ["Mehl und Eier verrühren."],
    components: null,
    ingredients: [
      { amount: "250", unit: "g", ingredient: { name: "Mehl" } },
      { amount: "1", unit: "prise", ingredient: { name: "Salz" } },
    ],
  } satisfies CookRecipeInput;

  it("rechnet die Mengen um, Prise bleibt", () => {
    const view = buildCookView(recipe, "de", 2);
    expect(view.tabs[0].ingredients.map((i) => i.amount)).toEqual(["125", "1"]);
  });

  it("ohne Portionen oder bei gleichen Portionen bleiben die Mengen", () => {
    expect(buildCookView(recipe).tabs[0].ingredients[0].amount).toBe("250");
    expect(buildCookView(recipe, "de", 4).tabs[0].ingredients[0].amount).toBe("250");
  });

  it("die gespeicherte Zuordnung Schritt -> Zutaten passt auch nach dem Umrechnen", async () => {
    const { tabFingerprint, assignTabOf, storedStepsForTab } = await import("@/lib/step-ingredients");
    const at4 = buildCookView(recipe, "de", 4).tabs[0];
    const stored = { version: 1, tabs: [{ hash: tabFingerprint(assignTabOf(at4)), steps: [[0]] }] };
    const at8 = buildCookView(recipe, "de", 8).tabs[0];
    expect(storedStepsForTab(stored, 0, at8)).toEqual([[0]]);
  });
});
