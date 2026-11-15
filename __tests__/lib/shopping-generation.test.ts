import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Prisma and AI before importing the module under test
vi.mock("@/lib/prisma", () => ({
  prisma: {
    mealPlan: { findMany: vi.fn() },
    ingredient: { upsert: vi.fn() },
    shoppingItem: { createMany: vi.fn() },
  },
}));

vi.mock("@/lib/ai", () => ({
  normalizeIngredientNames: vi.fn(),
}));

vi.mock("@/lib/ai-budget", () => ({
  allowAiEnrichment: vi.fn().mockResolvedValue(true),
}));

import { prisma } from "@/lib/prisma";
import { normalizeIngredientNames } from "@/lib/ai";
import { allowAiEnrichment } from "@/lib/ai-budget";
import { generateItemsForList } from "@/lib/shopping";

const mockPrisma = prisma as unknown as {
  mealPlan: { findMany: ReturnType<typeof vi.fn> };
  ingredient: { upsert: ReturnType<typeof vi.fn> };
  shoppingItem: { createMany: ReturnType<typeof vi.fn> };
};
const mockNormalize = normalizeIngredientNames as ReturnType<typeof vi.fn>;

function makeMeal(
  ingredientName: string,
  amount: number,
  unit: string,
  recipeServings: number,
  mealServings: number
) {
  return {
    servings: mealServings,
    recipe: {
      title: "Test Recipe",
      servings: recipeServings,
      ingredients: [
        {
          amount,
          unit,
          ingredient: { name: ingredientName },
        },
      ],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.ingredient.upsert.mockResolvedValue({ id: "ing-1" });
  mockPrisma.shoppingItem.createMany.mockResolvedValue({ count: 0 });
});

describe("generateItemsForList", () => {
  it("scales by servings: 200g Mehl for 4 servings, planned for 2 → 100g sent to aggregation", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Mehl", 200, "g", 4, 2)]);
    mockNormalize.mockResolvedValue([{ original: "Mehl", canonical: "Mehl", category: "Nudeln, Reis & Getreide" }]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.arrayContaining([expect.objectContaining({ amount: 100, unit: "g" })]) })
    );
  });

  it("AI synonym merge: Knoblauchzehe + Knoblauch → canonical Knoblauch, amounts summed", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([
      makeMeal("Knoblauchzehe", 2, "stueck", 4, 4),
      makeMeal("Knoblauch", 3, "stueck", 4, 4),
    ]);
    mockNormalize.mockResolvedValue([
      { original: "Knoblauchzehe", canonical: "Knoblauch", category: "Gewürze & Kräuter" },
      { original: "Knoblauch", canonical: "Knoblauch", category: "Gewürze & Kräuter" },
    ]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    // Should be merged into one shoppingItem with amount 5
    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.shoppingItem.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ amount: 5, unit: "stueck" })] })
    );
  });

  it("singular/plural: AI maps Tomaten → Tomate; 3 + 2 stueck = 5 stueck Tomate", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([
      makeMeal("Tomaten", 3, "stueck", 4, 4),
      makeMeal("Tomaten", 2, "stueck", 4, 4),
    ]);
    mockNormalize.mockResolvedValue([
      { original: "Tomaten", canonical: "Tomate", category: "Obst & Gemüse" },
    ]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.shoppingItem.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ amount: 5, unit: "stueck" })] })
    );
    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: "Tomate" } })
    );
  });

  it("no meals in date range → AI never called, 0 items created", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockNormalize).not.toHaveBeenCalled();
    expect(mockPrisma.shoppingItem.createMany).not.toHaveBeenCalled();
  });

  it("canned vs fresh: Dosentomaten + Tomatendose stay separate from fresh Tomaten", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([
      makeMeal("Dosentomaten", 400, "g", 4, 4),
      makeMeal("Tomatendose", 400, "g", 4, 4),
      makeMeal("Tomaten", 800, "g", 4, 4),
    ]);
    // AI correctly keeps processing form — canned ≠ fresh
    mockNormalize.mockResolvedValue([
      { original: "Dosentomaten", canonical: "Dosentomaten", category: "Konserven & Fertigprodukte" },
      { original: "Tomatendose", canonical: "Dosentomaten", category: "Konserven & Fertigprodukte" },
      { original: "Tomaten", canonical: "Tomate", category: "Obst & Gemüse" },
    ]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledTimes(1);
    const data = mockPrisma.shoppingItem.createMany.mock.calls[0][0].data;
    expect(data).toHaveLength(2);
    expect(data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ amount: 800, unit: "g" }), // Dosentomaten (400+400)
        expect.objectContaining({ amount: 800, unit: "g" }), // Tomate (800, separate)
      ])
    );
  });

  it("AI returns unknown unit → item stored as stueck, not dropped", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Sahne", 1, "Becher", 4, 4)]);
    mockNormalize.mockResolvedValue([
      { original: "Sahne", canonical: "Sahne", category: "Milchprodukte & Eier" },
    ]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ unit: "stueck" })] })
    );
  });

  it("keeps the raw names and skips the AI call when the family is over budget (#114)", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Tomaten", 3, "stueck", 4, 4)]);
    vi.mocked(allowAiEnrichment).mockResolvedValueOnce(false);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(allowAiEnrichment).toHaveBeenCalledWith("fam1", expect.any(String));
    expect(mockNormalize).not.toHaveBeenCalled();
    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: "Tomaten" }, create: { name: "Tomaten", category: "Sonstiges" } })
    );
    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ amount: 3, unit: "stueck" })] })
    );
  });

  // #195: Ingredient gilt für alle Familien, der Rückfall darf eine
  // vorhandene Kategorie nicht überschreiben.
  it("leaves an existing category alone when the family is over budget", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Milch", 1, "l", 4, 4)]);
    vi.mocked(allowAiEnrichment).mockResolvedValueOnce(false);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith({
      where: { name: "Milch" },
      update: {},
      create: { name: "Milch", category: "Sonstiges" },
    });
  });

  it("leaves an existing category alone when the AI gives none for the ingredient", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([
      makeMeal("Milch", 1, "l", 4, 4),
      makeMeal("Mehl", 200, "g", 4, 4),
    ]);
    mockNormalize.mockResolvedValue([
      { original: "Milch", canonical: "Milch", category: null },
    ]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: "Milch" }, update: {} })
    );
    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: "Mehl" }, update: {} })
    );
  });

  it("writes the category the AI assigned", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Milch", 1, "l", 4, 4)]);
    mockNormalize.mockResolvedValue([
      { original: "Milch", canonical: "Milch", category: "Milchprodukte & Eier" },
    ]);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith({
      where: { name: "Milch" },
      update: { category: "Milchprodukte & Eier" },
      create: { name: "Milch", category: "Milchprodukte & Eier" },
    });
  });
});

