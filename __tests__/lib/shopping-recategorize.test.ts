import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Prisma and AI before importing the module under test
vi.mock("@/lib/prisma", () => ({
  prisma: {
    shoppingItem: { findMany: vi.fn() },
    ingredient: { update: vi.fn() },
  },
}));

vi.mock("@/lib/ai", () => ({
  categorizeIngredients: vi.fn(),
}));

vi.mock("@/lib/ai-budget", () => ({
  allowAiEnrichment: vi.fn().mockResolvedValue(true),
}));

import { prisma } from "@/lib/prisma";
import { categorizeIngredients } from "@/lib/ai";
import { allowAiEnrichment } from "@/lib/ai-budget";
import { recategorizeListItems } from "@/lib/shopping";

const mockPrisma = prisma as unknown as {
  shoppingItem: { findMany: ReturnType<typeof vi.fn> };
  ingredient: { update: ReturnType<typeof vi.fn> };
};
const mockCategorize = categorizeIngredients as ReturnType<typeof vi.fn>;

function item(id: string, name: string, category: string) {
  return { ingredient: { id, name, category } };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.ingredient.update.mockResolvedValue({});
});

describe("recategorizeListItems", () => {
  it("writes the new category for items the AI re-sorted", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([
      item("ing-1", "Petersilie", "Sonstiges"),
    ]);
    mockCategorize.mockResolvedValue([
      { name: "Petersilie", category: "Gewürze & Kräuter" },
    ]);

    const updated = await recategorizeListItems("list-1", "fam-1", "de");

    expect(updated).toBe(1);
    expect(mockPrisma.ingredient.update).toHaveBeenCalledWith({
      where: { id: "ing-1" },
      data: { category: "Gewürze & Kräuter" },
    });
  });

  it("covers manual items too — the whole list is sent to the AI", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([
      item("ing-1", "Mehl", "Nudeln, Reis & Getreide"),
      item("ing-2", "Spülmittel", "Sonstiges"),
    ]);
    mockCategorize.mockResolvedValue([]);

    await recategorizeListItems("list-1", "fam-1", "de");

    expect(mockPrisma.shoppingItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { shoppingListId: "list-1" } })
    );
    expect(mockCategorize).toHaveBeenCalledWith(["Mehl", "Spülmittel"], "de");
  });

  it("leaves unchanged categories alone", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([
      item("ing-1", "Tomate", "Obst & Gemüse"),
    ]);
    mockCategorize.mockResolvedValue([{ name: "Tomate", category: "Obst & Gemüse" }]);

    const updated = await recategorizeListItems("list-1", "fam-1", "de");

    expect(updated).toBe(0);
    expect(mockPrisma.ingredient.update).not.toHaveBeenCalled();
  });

  it("keeps the existing category when the AI omits an ingredient", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([
      item("ing-1", "Tomate", "Obst & Gemüse"),
      item("ing-2", "Hefe", "Sonstiges"),
    ]);
    mockCategorize.mockResolvedValue([{ name: "Tomate", category: "Obst & Gemüse" }]);

    const updated = await recategorizeListItems("list-1", "fam-1", "de");

    expect(updated).toBe(0);
    expect(mockPrisma.ingredient.update).not.toHaveBeenCalled();
  });

  it("sends each ingredient only once when several items share it", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([
      item("ing-1", "Zwiebel", "Sonstiges"),
      item("ing-1", "Zwiebel", "Sonstiges"),
    ]);
    mockCategorize.mockResolvedValue([{ name: "Zwiebel", category: "Obst & Gemüse" }]);

    const updated = await recategorizeListItems("list-1", "fam-1", "de");

    expect(mockCategorize).toHaveBeenCalledWith(["Zwiebel"], "de");
    expect(updated).toBe(1);
    expect(mockPrisma.ingredient.update).toHaveBeenCalledTimes(1);
  });

  it("does not call the AI for an empty list", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([]);

    const updated = await recategorizeListItems("list-1", "fam-1", "de");

    expect(updated).toBe(0);
    expect(mockCategorize).not.toHaveBeenCalled();
  });

  it("skips the AI call and changes nothing when the family is over budget (#114)", async () => {
    mockPrisma.shoppingItem.findMany.mockResolvedValue([item("i1", "Mehl", "Sonstiges")]);
    vi.mocked(allowAiEnrichment).mockResolvedValueOnce(false);

    const updated = await recategorizeListItems("list-1", "fam-1", "de");

    expect(updated).toBe(0);
    expect(allowAiEnrichment).toHaveBeenCalledWith("fam-1", expect.any(String));
    expect(mockCategorize).not.toHaveBeenCalled();
    expect(mockPrisma.ingredient.update).not.toHaveBeenCalled();
  });
});
