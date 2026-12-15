import { describe, it, expect } from "vitest";
import { kdNutritionItems } from "@/lib/kd-nutrition";

describe("kdNutritionItems", () => {
  it("liefert alle sieben Werte in fester Reihenfolge, gerundet wie auf der Rezeptseite", () => {
    const items = kdNutritionItems({
      caloriesPerServing: "523.60",
      proteinPerServing: "31.25",
      fatPerServing: "18.04",
      saturatedFatPerServing: "6.5",
      carbsPerServing: "60",
      sugarPerServing: "9.96",
      fiberPerServing: "7.3",
    });
    expect(items.map((i) => [i.key, i.value])).toEqual([
      ["nutritionCalories", "~524"],
      ["nutritionProtein", "31.3 g"],
      ["nutritionFat", "18.0 g"],
      ["nutritionSaturatedFat", "6.5 g"],
      ["nutritionCarbs", "60.0 g"],
      ["nutritionSugar", "10.0 g"],
      ["nutritionFiber", "7.3 g"],
    ]);
  });

  it("lässt fehlende Werte weg", () => {
    const items = kdNutritionItems({ caloriesPerServing: "400", proteinPerServing: "25", fatPerServing: null, sugarPerServing: undefined, fiberPerServing: "" });
    expect(items.map((i) => i.key)).toEqual(["nutritionCalories", "nutritionProtein"]);
  });

  it("zeigt eine echte Null, aber keine Nicht-Zahl", () => {
    const items = kdNutritionItems({ caloriesPerServing: "0", sugarPerServing: "0.00", fatPerServing: "abc" });
    expect(items.map((i) => [i.key, i.value])).toEqual([
      ["nutritionCalories", "~0"],
      ["nutritionSugar", "0.0 g"],
    ]);
  });

  it("ohne Werte: leere Liste", () => {
    expect(kdNutritionItems({})).toEqual([]);
    expect(kdNutritionItems({ caloriesPerServing: null })).toEqual([]);
  });
});
