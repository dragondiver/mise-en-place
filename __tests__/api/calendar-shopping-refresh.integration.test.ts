/**
 * Integration tests for the calendar's effect on an existing shopping list:
 * changed servings (#150) and the auto-refresh after POST/PATCH/DELETE, which
 * used to append every row a second time (#152). Real Prisma, real list
 * generation — only auth, the AI and next/server's after() are mocked.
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

// Run after() work right away and keep its promise so tests can wait for it.
const pendingAfterWork = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      pendingAfterWork.push(Promise.resolve(fn()));
    },
  };
});

vi.mock("@/lib/ai", () => ({
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

import { POST as addMeal, PATCH as patchMeal, DELETE as removeMeal } from "@/app/api/calendar/route";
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

async function waitForAfterWork() {
  while (pendingAfterWork.length > 0) {
    await Promise.all(pendingAfterWork.splice(0));
  }
}

afterEach(async () => {
  await prisma.mealPlan.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
});

async function mehlOnList(listId: string): Promise<number[]> {
  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, ingredient: { name: MEHL } },
  });
  return items.map((i) => Number(i.amount)).sort((a, b) => a - b);
}

let recipeId: string;

/** Recipe for 4 with 200 g Mehl, created once. */
async function pfannkuchen(): Promise<string> {
  if (recipeId) return recipeId;
  const recipe = await prisma.recipe.create({
    data: { title: "Pfannkuchen", servings: 4, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
  });
  const mehl = await prisma.ingredient.create({ data: { name: MEHL } });
  await prisma.recipeIngredient.create({
    data: { recipeId: recipe.id, ingredientId: mehl.id, amount: 200, unit: "g" },
  });
  recipeId = recipe.id;
  return recipeId;
}

async function plan(date: string, servings = 4) {
  return prisma.mealPlan.create({
    data: { familyId: ctx.familyId, recipeId: await pfannkuchen(), date: new Date(date), servings, mealType: "dinner", userId: ctx.user.id },
  });
}

/** List for 9.–15.2.2025, generated from what is planned right now. */
async function weekList(): Promise<string> {
  const res = await createList(
    makeRequest("POST", "/api/shopping", { name: "Woche", startDate: "2025-02-09", endDate: "2025-02-15" })
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("calendar changes on an existing shopping list", () => {
  it("scales the list to changed servings, on its own and on ↻", async () => {
    const meal = await plan("2025-02-10");
    const listId = await weekList();
    expect(await mehlOnList(listId)).toEqual([200]);

    const patched = await patchMeal(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings: 2 }));
    expect(patched.status).toBe(200);
    await waitForAfterWork();
    expect(await mehlOnList(listId)).toEqual([100]);

    // The list's own refresh lands on the same state
    const refreshed = await refreshList(makeRequest("PATCH", "/api/shopping", {}, { id: listId }));
    expect(refreshed.status).toBe(200);
    expect(await mehlOnList(listId)).toEqual([100]);
  });

  it("survives several changes at once without doubling (#152)", async () => {
    const meal = await plan("2025-02-10");
    const listId = await weekList();

    // Three quick saves, their refreshes overlap
    const responses = await Promise.all(
      [5, 6, 8].map((servings) =>
        patchMeal(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings }))
      )
    );
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    await waitForAfterWork();

    const stored = await prisma.mealPlan.findUniqueOrThrow({ where: { id: meal.id } });
    expect(await mehlOnList(listId)).toEqual([200 * stored.servings / 4]);
  });

  it("adds a newly planned meal without doubling the existing rows (#152)", async () => {
    await plan("2025-02-10");
    const listId = await weekList();

    const res = await addMeal(makeRequest("POST", "/api/calendar", {
      recipeId: await pfannkuchen(), date: "2025-02-12", mealType: "dinner", servings: 2,
    }));
    expect(res.status).toBe(201);
    await waitForAfterWork();
    expect(await mehlOnList(listId)).toEqual([300]);
  });

  it("drops a removed meal without doubling the rest (#152)", async () => {
    await plan("2025-02-10");
    const second = await plan("2025-02-12", 2);
    const listId = await weekList();
    expect(await mehlOnList(listId)).toEqual([300]);

    const res = await removeMeal(makeRequest("DELETE", "/api/calendar", undefined, { id: second.id }));
    expect(res.status).toBe(200);
    await waitForAfterWork();
    expect(await mehlOnList(listId)).toEqual([200]);
  });

  it("keeps an amount added by hand onto a generated row", async () => {
    await plan("2025-02-10");
    const listId = await weekList();
    await prisma.shoppingItem.updateMany({
      where: { shoppingListId: listId, ingredient: { name: MEHL } },
      data: { manualAmount: 50, amount: 250 },
    });

    const res = await addMeal(makeRequest("POST", "/api/calendar", {
      recipeId: await pfannkuchen(), date: "2025-02-12", mealType: "dinner", servings: 2,
    }));
    expect(res.status).toBe(201);
    await waitForAfterWork();
    expect(await mehlOnList(listId)).toEqual([350]);
  });
});
