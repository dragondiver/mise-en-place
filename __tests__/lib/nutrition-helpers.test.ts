import { describe, it, expect, vi } from "vitest";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";

function makeTx(tagId = "tag-proteinreich") {
  return {
    tag: {
      upsert: vi.fn().mockResolvedValue({ id: tagId, name: "proteinreich" }),
    },
    recipeTag: {
      upsert: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe("syncProteinreichTag", () => {
  it("adds RecipeTag when protein > 25", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 30, tx as never);

    expect(tx.tag.upsert).toHaveBeenCalledWith({
      where: { name: "proteinreich" },
      update: {},
      create: { name: "proteinreich" },
    });
    expect(tx.recipeTag.upsert).toHaveBeenCalledWith({
      where: { recipeId_tagId: { recipeId: "recipe-1", tagId: "tag-proteinreich" } },
      update: {},
      create: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
    expect(tx.recipeTag.deleteMany).not.toHaveBeenCalled();
  });

  it("removes RecipeTag when protein = 25 (boundary)", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 25, tx as never);

    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({
      where: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
    expect(tx.recipeTag.upsert).not.toHaveBeenCalled();
  });

  it("removes RecipeTag when protein < 25", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 10, tx as never);

    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({
      where: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
  });

  it("removes RecipeTag when protein is null", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", null, tx as never);

    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({
      where: { recipeId: "recipe-1", tagId: "tag-proteinreich" },
    });
    expect(tx.recipeTag.upsert).not.toHaveBeenCalled();
  });

  it("is idempotent — calling twice with same input does not throw", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 30, tx as never);
    await syncProteinreichTag("recipe-1", 30, tx as never);
    expect(tx.recipeTag.upsert).toHaveBeenCalledTimes(2);
  });
});
