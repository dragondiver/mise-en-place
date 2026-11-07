import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { MEAL_TYPES } from "@/lib/meal-types";
import { createMealPlanSchema } from "@/lib/validators";

describe("MEAL_TYPES (#179)", () => {
  it("matches the Prisma enum MealType", () => {
    const schema = fs.readFileSync(path.join(__dirname, "../../prisma/schema.prisma"), "utf8");
    const enumBody = schema.match(/enum MealType \{([^}]*)\}/)![1];
    expect(enumBody.trim().split(/\s+/)).toEqual([...MEAL_TYPES]);
  });

  it("is what the meal plan validator accepts", () => {
    for (const mealType of MEAL_TYPES) {
      const r = createMealPlanSchema.safeParse({
        date: "2026-11-07", mealType, recipeId: "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f",
      });
      expect(r.success).toBe(true);
    }
    expect(createMealPlanSchema.safeParse({
      date: "2026-11-07", mealType: "brunch", recipeId: "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f",
    }).success).toBe(false);
  });
});
