import { describe, it, expect, vi } from "vitest";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";
import { isProteinRich } from "@/lib/kochbuch";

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

const TAG_WHERE = { recipeId: "recipe-1", tagId: "tag-proteinreich" };

async function decide(protein: number | null, calories: number | null) {
  const tx = makeTx();
  await syncProteinreichTag("recipe-1", protein, calories, tx as never);
  return tx;
}

describe("syncProteinreichTag (EU-Regel, #208)", () => {
  it("setzt den Tag bei >= 20 % der Energie aus Eiweiß", async () => {
    const tx = await decide(30, 400);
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

  it("entfernt den Tag: 30 g Eiweiß auf 900 kcal sind nicht proteinreich (früher > 25 g)", async () => {
    const tx = await decide(30, 900);
    expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({ where: TAG_WHERE });
    expect(tx.recipeTag.upsert).not.toHaveBeenCalled();
  });

  it("setzt den Tag auch unter 25 g, wenn der Energieanteil reicht (20 g auf 400 kcal)", async () => {
    const tx = await decide(20, 400);
    expect(tx.recipeTag.upsert).toHaveBeenCalled();
  });

  it("entfernt den Tag bei unbekannten Werten", async () => {
    for (const [p, c] of [[null, 400], [20, null], [null, null], [20, 0]] as const) {
      const tx = await decide(p, c);
      expect(tx.recipeTag.deleteMany).toHaveBeenCalledWith({ where: TAG_WHERE });
      expect(tx.recipeTag.upsert).not.toHaveBeenCalled();
    }
  });

  it("ist idempotent", async () => {
    const tx = makeTx();
    await syncProteinreichTag("recipe-1", 30, 400, tx as never);
    await syncProteinreichTag("recipe-1", 30, 400, tx as never);
    expect(tx.recipeTag.upsert).toHaveBeenCalledTimes(2);
  });

  it("Tag und Kochbuch-Filter entscheiden gleich, auch an der Grenze und bei fehlenden Werten", async () => {
    const cases: [number | null, number | null][] = [
      [20, 400], [19.9, 400], [20, 401], [15, 300], [2.8, 56], [2.79, 56],
      [30, 900], [0, 400], [null, 400], [20, null], [null, null], [20, 0],
    ];
    for (const [p, c] of cases) {
      const tx = await decide(p, c);
      const tagged = tx.recipeTag.upsert.mock.calls.length > 0;
      expect(tagged, `${p} g / ${c} kcal`).toBe(isProteinRich(p, c) === true);
    }
  });
});
