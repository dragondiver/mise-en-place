/**
 * "Neue Liste" (POST /api/shopping) mit Mahlzeiten im Zeitraum, also mit
 * echter Erzeugung: was passiert, wenn die Erzeugung wirft (#194), und was
 * die Erzeugung in die globale Zutat schreibt, wenn die KI keine Kategorie
 * liefert (#195). Echte Prisma, gemockt sind nur Auth, KI und KI-Budget.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@/lib/ai", () => ({
  assignShoppingNames: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/ai-budget", () => ({
  allowAiEnrichment: vi.fn().mockResolvedValue(true),
}));

import { POST as createList } from "@/app/api/shopping/route";
import { requireFamily } from "@/lib/auth-helpers";
import { assignShoppingNames } from "@/lib/ai";
import { allowAiEnrichment } from "@/lib/ai-budget";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const suffix = Math.random().toString(36).slice(2, 8);
const MILCH = `TestMilch-${suffix}`;
const ZUCKER = `TestZucker-${suffix}`;
const WEEK = { startDate: "2025-02-09", endDate: "2025-02-15" };

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);

  // Milchreis für 4 mit 1 l Milch, am 10.2. geplant
  const milch = await prisma.ingredient.create({ data: { name: MILCH, category: "Milchprodukte & Eier" } });
  const recipe = await prisma.recipe.create({
    data: { title: "Milchreis", servings: 4, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
  });
  await prisma.recipeIngredient.create({
    data: { recipeId: recipe.id, ingredientId: milch.id, amount: 1, unit: "l" },
  });
  await prisma.mealPlan.create({
    data: { familyId: ctx.familyId, recipeId: recipe.id, date: new Date("2025-02-10"), servings: 4, mealType: "dinner", userId: ctx.user.id },
  });
  await prisma.ingredient.create({ data: { name: ZUCKER, category: "Sonstiges" } });
});

afterEach(async () => {
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.ingredientMapping.deleteMany({ where: { familyId: ctx.familyId } });
  vi.mocked(assignShoppingNames).mockReset().mockResolvedValue([]);
  vi.mocked(allowAiEnrichment).mockReset().mockResolvedValue(true);
  await prisma.ingredient.update({ where: { name: MILCH }, data: { category: "Milchprodukte & Eier" } });
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { in: [MILCH, ZUCKER] } } });
  await prisma.$disconnect();
});

describe("POST /api/shopping, wenn die Erzeugung wirft (#194)", () => {
  it("lässt die alte Liste samt Handzeile stehen und meldet einen Fehler", async () => {
    const res1 = await createList(makeRequest("POST", "/api/shopping", { name: "Alt", ...WEEK }));
    expect(res1.status).toBe(201);
    const { id: oldId } = (await res1.json()) as { id: string };
    const zucker = await prisma.ingredient.findUniqueOrThrow({ where: { name: ZUCKER } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: oldId, ingredientId: zucker.id, amount: 500, unit: "g", isManual: true },
    });
    const before = await prisma.shoppingItem.findMany({
      where: { shoppingListId: oldId },
      orderBy: { id: "asc" },
    });
    expect(before).toHaveLength(2);

    vi.mocked(assignShoppingNames).mockRejectedValueOnce(new Error("529 overloaded"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res2 = await createList(makeRequest("POST", "/api/shopping", { name: "Neu", ...WEEK })).catch(() => null);
    errors.mockRestore();

    const lists = await prisma.shoppingList.findMany({ where: { familyId: ctx.familyId } });
    expect(lists.map((l) => l.id)).toEqual([oldId]);
    expect(lists[0].name).toBe("Alt");
    const after = await prisma.shoppingItem.findMany({
      where: { shoppingListId: oldId },
      orderBy: { id: "asc" },
    });
    expect(after).toEqual(before);

    expect(res2?.status).toBe(502);
  });

  it("ersetzt die alte Liste weiter, wenn die Erzeugung klappt, und nimmt die Handzeile mit", async () => {
    const res1 = await createList(makeRequest("POST", "/api/shopping", { name: "Alt", ...WEEK }));
    const { id: oldId } = (await res1.json()) as { id: string };
    const zucker = await prisma.ingredient.findUniqueOrThrow({ where: { name: ZUCKER } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: oldId, ingredientId: zucker.id, amount: 500, unit: "g", isManual: true },
    });

    const res2 = await createList(makeRequest("POST", "/api/shopping", { name: "Neu", ...WEEK }));
    expect(res2.status).toBe(201);
    const { id: newId } = (await res2.json()) as { id: string };

    const lists = await prisma.shoppingList.findMany({ where: { familyId: ctx.familyId } });
    expect(lists.map((l) => l.id)).toEqual([newId]);
    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newId },
      include: { ingredient: true },
    });
    expect(
      items.map((i) => [i.ingredient.name, Number(i.amount), i.unit, i.isManual]).sort()
    ).toEqual([
      [MILCH, 1, "l", false],
      [ZUCKER, 500, "g", true],
    ].sort());
  });
  it("nimmt eine Handzeile mit, die während der Erzeugung dazukam", async () => {
    const res1 = await createList(makeRequest("POST", "/api/shopping", { name: "Alt", ...WEEK }));
    const { id: oldId } = (await res1.json()) as { id: string };
    const zucker = await prisma.ingredient.findUniqueOrThrow({ where: { name: ZUCKER } });

    // Während die KI rechnet, trägt jemand Zucker in die alte Liste ein
    vi.mocked(assignShoppingNames).mockImplementationOnce(async () => {
      await prisma.shoppingItem.create({
        data: { shoppingListId: oldId, ingredientId: zucker.id, amount: 500, unit: "g", isManual: true },
      });
      return [];
    });
    const res2 = await createList(makeRequest("POST", "/api/shopping", { name: "Neu", ...WEEK }));
    expect(res2.status).toBe(201);
    const { id: newId } = (await res2.json()) as { id: string };

    const manual = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newId, isManual: true },
      include: { ingredient: true },
    });
    expect(manual.map((i) => [i.ingredient.name, Number(i.amount)])).toEqual([[ZUCKER, 500]]);
  });
});

describe("POST /api/shopping ohne KI-Kategorie (#195)", () => {
  it("lässt die Kategorie der Zutat stehen, wenn das KI-Budget erschöpft ist", async () => {
    vi.mocked(allowAiEnrichment).mockResolvedValue(false);

    const res = await createList(makeRequest("POST", "/api/shopping", { name: "Woche", ...WEEK }));
    expect(res.status).toBe(201);

    expect(assignShoppingNames).not.toHaveBeenCalled();
    const milch = await prisma.ingredient.findUniqueOrThrow({ where: { name: MILCH } });
    expect(milch.category).toBe("Milchprodukte & Eier");
  });

  it("schreibt die Kategorie, wenn die KI eine liefert", async () => {
    vi.mocked(assignShoppingNames).mockResolvedValueOnce([
      { shoppingName: MILCH, category: "Getränke", handling: "normal", part: null },
    ]);

    const res = await createList(makeRequest("POST", "/api/shopping", { name: "Woche", ...WEEK }));
    expect(res.status).toBe(201);

    const milch = await prisma.ingredient.findUniqueOrThrow({ where: { name: MILCH } });
    expect(milch.category).toBe("Getränke");
  });
});
