import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

import { aggregateIngredients } from "@/lib/shopping";

describe("aggregateIngredients", () => {
  it("merges same ingredients with same units", () => {
    const ingredients = [
      { ingredientId: "1", name: "Mehl", amount: 200, unit: "g", category: "Mehl" },
      { ingredientId: "1", name: "Mehl", amount: 300, unit: "g", category: "Mehl" },
    ];
    const result = aggregateIngredients(ingredients);
    expect(result).toHaveLength(1);
    expect(result[0].amount).toBe(500);
  });

  it("keeps different ingredients separate", () => {
    const ingredients = [
      { ingredientId: "1", name: "Mehl", amount: 200, unit: "g", category: "Mehl" },
      { ingredientId: "2", name: "Zucker", amount: 100, unit: "g", category: "Zucker" },
    ];
    const result = aggregateIngredients(ingredients);
    expect(result).toHaveLength(2);
  });

  it("keeps same ingredient with different units separate", () => {
    const ingredients = [
      { ingredientId: "1", name: "Milch", amount: 200, unit: "ml", category: "Milch" },
      { ingredientId: "1", name: "Milch", amount: 1, unit: "l", category: "Milch" },
    ];
    const result = aggregateIngredients(ingredients);
    expect(result).toHaveLength(2);
  });

  it("returns empty array for empty input", () => {
    expect(aggregateIngredients([])).toHaveLength(0);
  });
});
