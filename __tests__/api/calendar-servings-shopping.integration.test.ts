/**
 * Integration test for #150: servings changed in the calendar reach the
 * shopping list on its refresh (↻). Real Prisma, real list generation —
 * only auth and the AI are mocked (names stay raw, categories empty).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

import { PATCH as patchMeal } from "@/app/api/calendar/route";
import { POST as createList, PATCH as refreshList } from "@/app/api/shopping/route";
import { requireFamily } from "@/lib/auth-helpers";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const MEHL = `TestMehl-${Math.random().toString(36).slice(2, 8)}`;

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: MEHL } });
  await prisma.$disconnect();
});

async function mehlOnList(listId: string): Promise<number[]> {
  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, ingredient: { name: MEHL } },
  });
  return items.map((i) => Number(i.amount));
}

describe("servings from the calendar on the shopping list", () => {
  it("scales the list to the planned servings after a refresh", async () => {
    // Recipe for 4: 200 g Mehl, planned for 4 → 200 g on the list
    const recipe = await prisma.recipe.create({
      data: { title: "Pfannkuchen", servings: 4, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
    });
    const mehl = await prisma.ingredient.create({ data: { name: MEHL } });
    await prisma.recipeIngredient.create({
      data: { recipeId: recipe.id, ingredientId: mehl.id, amount: 200, unit: "g" },
    });
    const meal = await prisma.mealPlan.create({
      data: { familyId: ctx.familyId, recipeId: recipe.id, date: new Date("2025-02-10"), servings: 4, mealType: "dinner", userId: ctx.user.id },
    });

    const created = await createList(
      makeRequest("POST", "/api/shopping", { name: "Woche", startDate: "2025-02-09", endDate: "2025-02-15" })
    );
    expect(created.status).toBe(201);
    const { id: listId } = (await created.json()) as { id: string };
    expect(await mehlOnList(listId)).toEqual([200]);

    // Calendar: 4 → 2 servings, then the list's own refresh
    const patched = await patchMeal(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings: 2 }));
    expect(patched.status).toBe(200);

    const refreshed = await refreshList(makeRequest("PATCH", "/api/shopping", {}, { id: listId }));
    expect(refreshed.status).toBe(200);
    expect(await mehlOnList(listId)).toEqual([100]);
  });
});
