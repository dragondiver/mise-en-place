import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ai", () => ({ classifyComponentsWithAI: vi.fn() }));

import { classifyComponentsWithAI } from "@/lib/ai";
import {
  titleSuggestsMultipleComponents,
  shouldClassifyComponents,
  assignInstructionsToComponents,
  classifyRecipeComponents,
  classifyComponentsForRecipes,
} from "@/lib/component-classification";

const ing = (name: string) => ({ name, amount: 1, unit: "g" });
const SIX = ["a", "b", "c", "d", "e", "f"].map(ing);

beforeEach(() => vi.mocked(classifyComponentsWithAI).mockReset());

describe("titleSuggestsMultipleComponents", () => {
  it.each([
    ["Burger mit Pommes und Dip", true],
    ["Hähnchen-Spieße mit Quinoa Taboulé", true],
    ["Nudeln & Soße", true],
    ["Reis + Gemüse", true],
    ["Brot und Butter", true],
    ["BURGER MIT POMMES FRITES", true],
    ["Kartoffelsalat mit Würstchen", false],
    ["Spaghetti Carbonara", false],
    ["Hundefutter", false],
  ])("%s -> %s", (title, expected) => {
    expect(titleSuggestsMultipleComponents(title)).toBe(expected);
  });
});

describe("shouldClassifyComponents", () => {
  it("braucht Titel und mindestens 6 Zutaten", () => {
    expect(shouldClassifyComponents("Burger mit Pommes und Dip", 6)).toBe(true);
    expect(shouldClassifyComponents("Burger mit Pommes und Dip", 5)).toBe(false);
    expect(shouldClassifyComponents("Spaghetti Carbonara", 12)).toBe(false);
  });
});

describe("assignInstructionsToComponents", () => {
  it("leaves everything unassigned without any match", () => {
    const components = [{ name: "Hähnchen", ingredients: [], instructions: [] as string[] }];
    assignInstructionsToComponents(["Vorheizen.", "Warten."], components);
    expect(components[0].instructions).toEqual([]);
  });

  it("ordnet per Namenswort zu, unbenannte Schritte folgen der letzten Komponente", () => {
    const components = [
      { name: "Hähnchen-Spieße", ingredients: [], instructions: [] as string[] },
      { name: "Quinoa-Taboulé", ingredients: [], instructions: [] as string[] },
    ];
    assignInstructionsToComponents(
      ["Vorab alles bereitstellen.", "Die Hähnchen marinieren.", "Grillen.", "Quinoa kochen."],
      components
    );
    expect(components[0].instructions).toEqual(["Vorab alles bereitstellen.", "Die Hähnchen marinieren.", "Grillen."]);
    expect(components[1].instructions).toEqual(["Quinoa kochen."]);
  });
});

describe("classifyRecipeComponents", () => {
  it("mappt Indizes auf Zutaten und ordnet Schritte zu", async () => {
    vi.mocked(classifyComponentsWithAI).mockResolvedValue([
      { name: "Burger", ingredientIndices: [0, 1, 2] },
      { name: "Pommes", ingredientIndices: [3, 4, 5, 99] },
    ]);
    const result = await classifyRecipeComponents({
      title: "Burger mit Pommes und Dip",
      ingredients: SIX,
      instructions: ["Burger braten.", "Pommes backen."],
    });
    expect(result).toEqual([
      { name: "Burger", ingredients: SIX.slice(0, 3), instructions: ["Burger braten."] },
      { name: "Pommes", ingredients: SIX.slice(3), instructions: ["Pommes backen."] },
    ]);
  });

  it("liefert undefined, wenn die KI null liefert", async () => {
    vi.mocked(classifyComponentsWithAI).mockResolvedValue(null);
    expect(
      await classifyRecipeComponents({ title: "x", ingredients: SIX, instructions: [] })
    ).toBeUndefined();
  });

  it("fängt Fehler bei der Auswertung ab und loggt sie", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(classifyComponentsWithAI).mockResolvedValue([{ name: "A", ingredientIndices: null }] as never);
    expect(
      await classifyRecipeComponents({ title: "x", ingredients: SIX, instructions: [] })
    ).toBeUndefined();
    expect(err.mock.calls.length).toBe(1);
    err.mockRestore();
  });
});

describe("classifyComponentsForRecipes", () => {
  it("klassifiziert nur passende Rezepte ohne Komponenten", async () => {
    vi.mocked(classifyComponentsWithAI).mockResolvedValue([
      { name: "Burger", ingredientIndices: [0, 1, 2] },
      { name: "Pommes", ingredientIndices: [3, 4, 5] },
    ]);
    const treffer = { title: "Burger mit Pommes und Dip", ingredients: SIX, instructions: ["Burger braten."] };
    const einfach = { title: "Spaghetti", ingredients: SIX, instructions: [] };
    const kurz = { title: "Burger mit Pommes und Dip", ingredients: SIX.slice(0, 2), instructions: [] };
    const fertig = { title: "Burger mit Pommes und Dip", ingredients: SIX, instructions: [], components: [] };
    await classifyComponentsForRecipes([treffer, einfach, kurz, fertig]);
    expect(classifyComponentsWithAI).toHaveBeenCalledTimes(1);
    expect(treffer).toHaveProperty("components");
    expect(einfach).not.toHaveProperty("components");
    expect(kurz).not.toHaveProperty("components");
  });
});
