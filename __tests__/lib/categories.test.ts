import { describe, it, expect } from "vitest";
import { INGREDIENT_CATEGORIES, DEFAULT_CATEGORY } from "@/lib/categories";

describe("categories", () => {
  it("DEFAULT_CATEGORY ist Teil der Liste", () => {
    expect(INGREDIENT_CATEGORIES).toContain(DEFAULT_CATEGORY);
  });
  it("Rückfall bleibt Sonstiges (Vertrag mit telefon-ai und Bestandsdaten)", () => {
    expect(DEFAULT_CATEGORY).toBe("Sonstiges");
  });
});
