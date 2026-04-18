import { describe, it, expect } from "vitest";
import { aggregateIngredients, subtractPantry } from "@/lib/shopping";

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

describe("subtractPantry", () => {
  it("removes items that are in the pantry (null amount)", () => {
    const items = [
      { ingredientId: "1", name: "Mehl", amount: 500, unit: "g", category: "Mehl" },
      { ingredientId: "2", name: "Zucker", amount: 100, unit: "g", category: "Zucker" },
    ];
    const pantry = [{ ingredientId: "1", amount: null, unit: null }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Zucker");
  });

  it("returns all items when pantry is empty", () => {
    const items = [
      { ingredientId: "1", name: "Mehl", amount: 200, unit: "g", category: "Mehl" },
    ];
    expect(subtractPantry(items, [])).toHaveLength(1);
  });

  it("returns empty array when items is empty", () => {
    expect(subtractPantry([], [{ ingredientId: "1", amount: null, unit: null }])).toHaveLength(0);
  });

  it("preserves items whose id is not in pantry", () => {
    const items = [
      { ingredientId: "2", name: "Zucker", amount: 100, unit: "g", category: "Zucker" },
    ];
    const pantry = [{ ingredientId: "1", amount: 200, unit: "g" }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Zucker");
  });

  it("subtracts partial pantry amount when same unit", () => {
    const items = [
      { ingredientId: "1", name: "Mehl", amount: 500, unit: "g", category: "Mehl" },
    ];
    const pantry = [{ ingredientId: "1", amount: 200, unit: "g" }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(1);
    expect(result[0].amount).toBe(300);
  });

  it("removes item when pantry covers full amount", () => {
    const items = [
      { ingredientId: "1", name: "Mehl", amount: 200, unit: "g", category: "Mehl" },
    ];
    const pantry = [{ ingredientId: "1", amount: 200, unit: "g" }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(0);
  });

  it("removes item entirely when pantry has different unit (conservative)", () => {
    const items = [
      { ingredientId: "1", name: "Milch", amount: 500, unit: "ml", category: "Milch" },
    ];
    const pantry = [{ ingredientId: "1", amount: 1, unit: "l" }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(0);
  });

  it("removes item entirely when pantry has null amount", () => {
    const items = [
      { ingredientId: "1", name: "Salz", amount: 5, unit: "g", category: "Gewuerze" },
    ];
    const pantry = [{ ingredientId: "1", amount: null, unit: "g" }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(0);
  });
});
