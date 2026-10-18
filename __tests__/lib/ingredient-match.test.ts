import { describe, it, expect } from "vitest";
import { isSameIngredientName } from "@/lib/ingredient-match";

describe("isSameIngredientName", () => {
  it.each([
    ["Ei", "Eier"],
    ["Tomate", "Tomaten"],
    ["Eier", "Ei"],
    ["Tomaten", "Tomate"],
    ["Zwiebel", "Zwiebeln"],
    ["Kartoffel", "Kartoffeln"],
    ["Brot", "Brote"],
    ["Avocado", "Avocados"],
    ["Apfel", "Äpfel"],
    ["Nuss", "Nüsse"],
    ["Rote Zwiebel", "rote Zwiebeln"],
  ])("%s und %s sind dieselbe Zutat", (a, b) => {
    expect(isSameIngredientName(a, b)).toBe(true);
  });

  it("ignoriert Groß-/Kleinschreibung und Leerraum", () => {
    expect(isSameIngredientName("  tomaten ", "Tomate")).toBe(true);
    expect(isSameIngredientName("Ei", "EI")).toBe(true);
  });

  it.each([
    ["Ei", "Eis"],
    ["Tomate", "Tomatenmark"],
    ["Joghurt", "Joghurt, natur"],
    ["Kraut", "Kräuter"],
    ["Ei", "Essig"],
    ["Milch", "Mehl"],
    ["Zwiebel", "Knoblauch"],
    ["Tomate", "Kartoffel"],
  ])("%s und %s werden nicht verwechselt", (a, b) => {
    expect(isSameIngredientName(a, b)).toBe(false);
  });
});
