import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Prisma and AI before importing the module under test
vi.mock("@/lib/prisma", () => ({
  prisma: {
    mealPlan: { findMany: vi.fn() },
    ingredient: { upsert: vi.fn() },
    shoppingItem: { createMany: vi.fn() },
    ingredientMapping: { findMany: vi.fn(), createMany: vi.fn() },
  },
}));

vi.mock("@/lib/ai", () => ({
  assignShoppingNames: vi.fn(),
}));

vi.mock("@/lib/ai-budget", () => ({
  allowAiEnrichment: vi.fn().mockResolvedValue(true),
}));

import { prisma } from "@/lib/prisma";
import { assignShoppingNames } from "@/lib/ai";
import { allowAiEnrichment } from "@/lib/ai-budget";
import { generateItemsForList } from "@/lib/shopping";

const mockPrisma = prisma as unknown as {
  mealPlan: { findMany: ReturnType<typeof vi.fn> };
  ingredient: { upsert: ReturnType<typeof vi.fn> };
  shoppingItem: { createMany: ReturnType<typeof vi.fn> };
  ingredientMapping: { findMany: ReturnType<typeof vi.fn>; createMany: ReturnType<typeof vi.fn> };
};
const mockNormalize = assignShoppingNames as ReturnType<typeof vi.fn>;

type Assignment = {
  shoppingName: string;
  category: string | null;
  handling?: "normal" | "skip" | "noAmount";
  part?: "zehe" | "ganz" | null;
};

// Antwort des Modells je Rohname; ein Name ohne Eintrag bekommt keine Antwort (null).
function modelAnswers(byRaw: Record<string, Assignment>) {
  mockNormalize.mockImplementation(async (names: string[]) =>
    names.map((n) => {
      const a = byRaw[n];
      return a ? { handling: "normal", part: null, ...a } : null;
    })
  );
}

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
  mockNormalize.mockReset();
  mockPrisma.ingredient.upsert.mockResolvedValue({ id: "ing-1" });
  mockPrisma.shoppingItem.createMany.mockResolvedValue({ count: 0 });
  mockPrisma.ingredientMapping.findMany.mockResolvedValue([]);
  mockPrisma.ingredientMapping.createMany.mockResolvedValue({ count: 0 });
});

describe("generateItemsForList", () => {
  it("scales by servings: 200g Mehl for 4 servings, planned for 2 → 100g sent to aggregation", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Mehl", 200, "g", 4, 2)]);
    modelAnswers({
      "Mehl": { shoppingName: "Mehl", category: "Nudeln, Reis & Getreide" },
    });

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.arrayContaining([expect.objectContaining({ amount: 100, unit: "g" })]) })
    );
  });

  it("same shopping name for two raw names: amounts summed", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([
      makeMeal("Knoblauchzehe", 2, "stueck", 4, 4),
      makeMeal("Knoblauch", 3, "stueck", 4, 4),
    ]);
    modelAnswers({
      "Knoblauchzehe": { shoppingName: "Knoblauch", category: "Gewürze & Kräuter" },
      "Knoblauch": { shoppingName: "Knoblauch", category: "Gewürze & Kräuter" },
    });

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
    modelAnswers({
      "Tomaten": { shoppingName: "Tomate", category: "Obst & Gemüse" },
    });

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
    // Die Zutaten-ID folgt dem Einkaufsnamen, damit der Test Tomate von Dosentomaten unterscheidet.
    mockPrisma.ingredient.upsert.mockImplementation(async ({ where }: { where: { name: string } }) => ({
      id: `ing-${where.name}`,
    }));
    // AI correctly keeps processing form — canned ≠ fresh
    modelAnswers({
      "Dosentomaten": { shoppingName: "Dosentomaten", category: "Konserven & Fertigprodukte" },
      "Tomatendose": { shoppingName: "Dosentomaten", category: "Konserven & Fertigprodukte" },
      "Tomaten": { shoppingName: "Tomate", category: "Obst & Gemüse" },
    });

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.shoppingItem.createMany).toHaveBeenCalledTimes(1);
    const data = mockPrisma.shoppingItem.createMany.mock.calls[0][0].data;
    expect(data).toHaveLength(2);
    const byIngredient = Object.fromEntries(
      data.map((d: { ingredientId: string; amount: number; unit: string }) => [d.ingredientId, d]),
    );
    expect(byIngredient["ing-Dosentomaten"]).toMatchObject({ amount: 800, unit: "g" }); // 400 + 400
    expect(byIngredient["ing-Tomate"]).toMatchObject({ amount: 800, unit: "g" }); // 800, separate
  });

  it("AI returns unknown unit → item stored as stueck, not dropped", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([makeMeal("Sahne", 1, "Becher", 4, 4)]);
    modelAnswers({
      "Sahne": { shoppingName: "Sahne", category: "Milchprodukte & Eier" },
    });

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
    modelAnswers({
      "Milch": { shoppingName: "Milch", category: null },
    });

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
    modelAnswers({
      "Milch": { shoppingName: "Milch", category: "Milchprodukte & Eier" },
    });

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith({
      where: { name: "Milch" },
      update: { category: "Milchprodukte & Eier" },
      create: { name: "Milch", category: "Milchprodukte & Eier" },
    });
  });
});


// #370: Rohnamen aus Tangia, One-Pot-Hähnchen und Kürbis-Kichererbsen-Salat.
// Das Modell ist hier gemockt: der Test prüft, was der Code aus den Zuordnungen
// macht, nicht, ob der Prompt gute Namen liefert.
describe("Zuordnung pro Familie (#370)", () => {
  function meal(ingredients: [string, number, string][]) {
    return {
      servings: 4,
      recipe: {
        title: "Test",
        servings: 4,
        ingredients: ingredients.map(([name, amount, unit]) => ({ amount, unit, ingredient: { name } })),
      },
    };
  }

  const MEALS = [
    meal([
      ["große Zwiebeln, in Scheiben geschnitten", 2, "stueck"],
      ["frisches Koriandergrün, grob gehackt", 1, "bund"],
      ["schwarzer Pfeffer aus der Mühle", 1, "prise"],
      ["Meersalz", 0.67, "prise"],
      ["kochend heißes Wasser", 500, "ml"],
      ["Knoblauchzehen, in dünne Scheiben geschnitten", 8, "stueck"],
      ["Bestes Olivenöl (für die Sauce)", 2, "el"],
    ]),
    meal([
      ["Kleine rote Zwiebel, fein gewürfelt", 1, "stueck"],
      ["Frisches Koriandergrün, grob gehackt", 1, "bund"],
      ["frisch gemahlener schwarzer Pfeffer", 2, "prise"],
      ["Wasser (nach Geschmack)", 1, "l"],
      ["kleine Knoblauchknollen, Zehen halbiert", 1.33, "stueck"],
      ["Olivenöl", 60, "ml"],
    ]),
    meal([["Olivenöl", 2, "el"], ["Salz", 1, "prise"]]),
  ];

  const ANSWERS: Record<string, Assignment> = {
    "große Zwiebeln, in Scheiben geschnitten": { shoppingName: "Zwiebel", category: "Obst & Gemüse" },
    "Kleine rote Zwiebel, fein gewürfelt": { shoppingName: "Zwiebel, rot", category: "Obst & Gemüse" },
    "frisches Koriandergrün, grob gehackt": { shoppingName: "Koriandergrün, frisch", category: "Obst & Gemüse" },
    "Frisches Koriandergrün, grob gehackt": { shoppingName: "Koriandergrün, frisch", category: "Obst & Gemüse" },
    "schwarzer Pfeffer aus der Mühle": { shoppingName: "Pfeffer", category: "Gewürze & Kräuter", handling: "noAmount" },
    "frisch gemahlener schwarzer Pfeffer": { shoppingName: "Pfeffer", category: "Gewürze & Kräuter", handling: "noAmount" },
    "Meersalz": { shoppingName: "Salz", category: "Gewürze & Kräuter", handling: "noAmount" },
    "Salz": { shoppingName: "Salz", category: "Gewürze & Kräuter", handling: "noAmount" },
    "kochend heißes Wasser": { shoppingName: "Wasser", category: "Getränke", handling: "skip" },
    "Wasser (nach Geschmack)": { shoppingName: "Wasser", category: "Getränke", handling: "skip" },
    "Knoblauchzehen, in dünne Scheiben geschnitten": { shoppingName: "Knoblauchknolle", category: "Obst & Gemüse", part: "zehe" },
    "kleine Knoblauchknollen, Zehen halbiert": { shoppingName: "Knoblauchknolle", category: "Obst & Gemüse", part: "ganz" },
    "Bestes Olivenöl (für die Sauce)": { shoppingName: "Olivenöl", category: "Öle & Essig" },
    "Olivenöl": { shoppingName: "Olivenöl", category: "Öle & Essig" },
  };

  function written() {
    const calls = mockPrisma.ingredient.upsert.mock.calls.map((c) => c[0].where.name as string);
    return calls.sort();
  }

  it("baut die Liste aus den Zuordnungen: ein Koriander, ein Pfeffer, ein Salz, kein Wasser, Olivenöl in einer Zeile, Knoblauch in Knollen", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue(MEALS);
    modelAnswers(ANSWERS);
    mockPrisma.ingredient.upsert.mockImplementation(async ({ where }: { where: { name: string } }) => ({ id: `id-${where.name}` }));

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(written()).toEqual(["Knoblauchknolle", "Koriandergrün, frisch", "Olivenöl", "Pfeffer", "Salz", "Zwiebel", "Zwiebel, rot"]);
    const data = mockPrisma.shoppingItem.createMany.mock.calls[0][0].data as { ingredientId: string; amount: number; unit: string }[];
    const row = (name: string) => data.filter((d) => d.ingredientId === `id-${name}`).map((d) => [d.amount, d.unit]);
    expect(row("Olivenöl")).toEqual([[2 * 15 + 60 + 2 * 15, "ml"]]);
    expect(row("Knoblauchknolle")).toEqual([[3, "stueck"]]);
    expect(row("Koriandergrün, frisch")).toEqual([[2, "bund"]]);
    expect(row("Pfeffer")).toEqual([[0, "prise"]]);
    expect(row("Salz")).toEqual([[0, "prise"]]);
    expect(data.some((d) => d.ingredientId === "id-Wasser")).toBe(false);
  });

  it("speichert die Zuordnungen mit skipDuplicates, damit eine Korrektur von Hand nie überschrieben wird", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue(MEALS);
    modelAnswers(ANSWERS);

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    const arg = mockPrisma.ingredientMapping.createMany.mock.calls[0][0];
    expect(arg.skipDuplicates).toBe(true);
    // 15 Zeilen in den Rezepten, "Frisches/frisches Koriandergrün" und "Olivenöl" je doppelt
    expect(arg.data).toHaveLength(13);
    expect(arg.data[0]).toEqual(expect.objectContaining({ familyId: "fam1", source: "ai" }));
  });

  it("zweites Aktualisieren: bekannte Namen kommen aus dem Speicher, kein Modellaufruf", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue(MEALS);
    mockPrisma.ingredientMapping.findMany.mockResolvedValue(
      Object.entries(ANSWERS).map(([raw, a]) => ({
        rawKey: raw.toLowerCase(),
        shoppingName: a.shoppingName,
        category: a.category,
        handling: a.handling ?? "normal",
        part: a.part ?? null,
      }))
    );
    mockPrisma.ingredient.upsert.mockImplementation(async ({ where }: { where: { name: string } }) => ({ id: `id-${where.name}` }));

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockNormalize).not.toHaveBeenCalled();
    expect(mockPrisma.ingredientMapping.createMany).not.toHaveBeenCalled();
    const data = mockPrisma.shoppingItem.createMany.mock.calls[0][0].data as { ingredientId: string; amount: number }[];
    expect(data.find((d) => d.ingredientId === "id-Knoblauchknolle")?.amount).toBe(3);
  });

  it("eine Korrektur von Hand gilt, das Modell wird für diesen Namen nicht gefragt", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([meal([["frisches Koriandergrün, grob gehackt", 1, "bund"]])]);
    mockPrisma.ingredientMapping.findMany.mockResolvedValue([
      { rawKey: "frisches koriandergrün, grob gehackt", shoppingName: "Koriander", category: null, handling: "normal", part: null },
    ]);
    mockPrisma.ingredient.upsert.mockResolvedValue({ id: "i" });

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockNormalize).not.toHaveBeenCalled();
    expect(mockPrisma.ingredient.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { name: "Koriander" } }));
  });

  it("Rückfall (keine Antwort für die Nummer): Rohname auf der Liste, nichts gespeichert", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([meal([["Hokkaido", 1, "stueck"], ["Milch", 1, "l"]])]);
    modelAnswers({ Milch: { shoppingName: "Milch", category: "Milchprodukte & Eier" } });

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(written()).toEqual(["Hokkaido", "Milch"]);
    const stored = mockPrisma.ingredientMapping.createMany.mock.calls[0][0].data as { rawName: string }[];
    expect(stored.map((s) => s.rawName)).toEqual(["Milch"]);
  });

  it("übergibt dem Modell die vorhandenen Einkaufsnamen der Familie", async () => {
    mockPrisma.mealPlan.findMany.mockResolvedValue([meal([["Hokkaido", 1, "stueck"]])]);
    mockPrisma.ingredientMapping.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ shoppingName: "Zwiebel, rot" }]);
    modelAnswers({});

    await generateItemsForList("fam1", "list1", new Date(), new Date(), "de");

    expect(mockNormalize).toHaveBeenCalledWith(["Hokkaido"], ["Zwiebel, rot"], "de");
  });
});
