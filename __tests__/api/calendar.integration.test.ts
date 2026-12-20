/**
 * Integration tests for POST/PATCH/DELETE /api/calendar
 *
 * Tests meal plan mutations and auto-refresh of the active shopping list.
 * Only auth, the shopping lib and next/server's after() are mocked — DB is real.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({
    adapter,
    transactionOptions: { maxWait: 10000, timeout: 30000 },
  });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
  badRequest: (msg: string) =>
    new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    }),
}));

// The route schedules the shopping-list refresh with `after()`. Outside a
// request scope the real one throws, so run the callback right away and keep
// its promise: the tests wait for exactly that work instead of guessing with
// fixed sleeps (#96). Everything else from next/server stays real.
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

// Mock regenerateListItems so we can assert it was called without real AI
vi.mock("@/lib/shopping", () => ({
  regenerateListItems: vi.fn().mockResolvedValue(undefined),
}));

import { GET, POST, PATCH, DELETE } from "@/app/api/calendar/route";
import { requireFamily } from "@/lib/auth-helpers";
import { regenerateListItems } from "@/lib/shopping";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();

/** Wait until all work scheduled via `after()` has finished. */
async function waitForAfterWork() {
  while (pendingAfterWork.length > 0) {
    await Promise.all(pendingAfterWork.splice(0));
  }
}
let ctx: TestContext;
let recipeId: string;

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);

  // Seed a recipe so we can add meal plans
  const recipe = await prisma.recipe.create({
    data: {
      title: "Testsalat",
      servings: 2,
      instructions: [],
      familyId: ctx.familyId,
      createdById: ctx.user.id,
    },
  });
  recipeId = recipe.id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

afterEach(async () => {
  await prisma.mealPlan.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  vi.mocked(regenerateListItems).mockClear();
});

// ---------------------------------------------------------------------------
// POST /api/calendar
// ---------------------------------------------------------------------------

describe("POST /api/calendar", () => {
  it("creates a meal plan entry and returns 201", async () => {
    const req = makeRequest("POST", "/api/calendar", {
      recipeId,
      date: "2025-06-10",
      mealType: "dinner",
      servings: 2,
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBeTruthy();
  });

  it("triggers auto-refresh when meal date is within active list range", async () => {
    // Create a shopping list covering the meal date
    const list = await prisma.shoppingList.create({
      data: {
        name: "Test List",
        startDate: new Date("2025-01-01"),
        endDate: new Date("2025-01-31"),
        familyId: ctx.familyId,
      },
    });

    const req = makeRequest("POST", "/api/calendar", {
      recipeId,
      date: "2025-01-15",
      mealType: "dinner",
      servings: 2,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);

    await waitForAfterWork();

    expect(regenerateListItems).toHaveBeenCalledWith(
      ctx.familyId,
      list.id,
      expect.any(Date),
      expect.any(Date),
      expect.any(String)
    );
  });

  it("does NOT trigger auto-refresh when meal date is outside list range", async () => {
    // List covers January, meal is in March
    await prisma.shoppingList.create({
      data: {
        name: "Test List",
        startDate: new Date("2025-01-01"),
        endDate: new Date("2025-01-31"),
        familyId: ctx.familyId,
      },
    });

    const req = makeRequest("POST", "/api/calendar", {
      recipeId,
      date: "2025-03-15",
      mealType: "dinner",
      servings: 2,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);

    // The refresh must have been scheduled and finished — otherwise "not
    // called" would pass without the range check ever running.
    expect(pendingAfterWork).toHaveLength(1);
    await waitForAfterWork();

    expect(regenerateListItems).not.toHaveBeenCalled();
  });

  it("does NOT trigger auto-refresh when no shopping list exists", async () => {
    const req = makeRequest("POST", "/api/calendar", {
      recipeId,
      date: "2025-01-15",
      mealType: "dinner",
      servings: 2,
    });

    const res = await POST(req);
    expect(res.status).toBe(201);

    // The refresh must have been scheduled and finished — otherwise "not
    // called" would pass without the range check ever running.
    expect(pendingAfterWork).toHaveLength(1);
    await waitForAfterWork();

    expect(regenerateListItems).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Mehrere Rezepte pro Mahlzeit (Feiertagsmenü: Vorspeise, Hauptgang, Nachtisch)
// ---------------------------------------------------------------------------

describe("POST /api/calendar, mehrere Rezepte in einer Mahlzeit", () => {
  async function recipe(title: string, servings = 4) {
    return prisma.recipe.create({
      data: { title, servings, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
    });
  }
  function plan(recipeId: string, servings?: number) {
    return POST(makeRequest("POST", "/api/calendar", { recipeId, date: "2025-12-25", mealType: "dinner", servings }));
  }

  it("behält alle Rezepte und liefert sie in der Reihenfolge des Eintragens", async () => {
    const vorspeise = await recipe("Feldsalat");
    const hauptgang = await recipe("Rinderbraten");
    const nachtisch = await recipe("Mousse au Chocolat");
    for (const r of [vorspeise, hauptgang, nachtisch]) {
      expect((await plan(r.id)).status).toBe(201);
    }

    const res = await GET(makeRequest("GET", "/api/calendar", undefined, { start: "2025-12-25", end: "2025-12-25" }));
    expect(res.status).toBe(200);
    const meals = (await res.json()) as { mealType: string; recipe: { title: string } }[];
    expect(meals.map((m) => [m.mealType, m.recipe.title])).toEqual([
      ["dinner", "Feldsalat"],
      ["dinner", "Rinderbraten"],
      ["dinner", "Mousse au Chocolat"],
    ]);
  });

  it("legt dasselbe Rezept kein zweites Mal an, sondern übernimmt die neuen Portionen", async () => {
    const braten = await recipe("Gänsebraten");
    const first = await (await plan(braten.id, 4)).json();
    const second = await (await plan(braten.id, 8)).json();

    expect(second.id).toBe(first.id);
    const rows = await prisma.mealPlan.findMany({ where: { familyId: ctx.familyId, recipeId: braten.id } });
    expect(rows.map((r) => r.servings)).toEqual([8]);
  });

  it("entfernt nur das eine Rezept und lässt die anderen der Mahlzeit stehen", async () => {
    const suppe = await recipe("Maronensuppe");
    const ente = await recipe("Ente");
    const a = await (await plan(suppe.id)).json();
    await plan(ente.id);

    const res = await DELETE(makeRequest("DELETE", "/api/calendar", undefined, { id: a.id }));
    expect(res.status).toBe(200);

    const left = await prisma.mealPlan.findMany({ where: { familyId: ctx.familyId, date: new Date("2025-12-25") } });
    expect(left.map((m) => m.recipeId)).toEqual([ente.id]);
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/calendar (#150)
// ---------------------------------------------------------------------------

describe("POST /api/calendar, Portionen über dem Kalender-Limit", () => {
  it("begrenzt die Portionen eines großen Rezepts auf 20", async () => {
    const big = await prisma.recipe.create({
      data: { title: "Großes Rezept", servings: 60, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
    });
    const res = await POST(makeRequest("POST", "/api/calendar", { recipeId: big.id, date: "2025-06-11", mealType: "dinner" }));
    expect(res.status).toBe(201);
    const stored = await prisma.mealPlan.findFirst({ where: { familyId: ctx.familyId, recipeId: big.id } });
    expect(stored?.servings).toBe(20);
  });

  it("lehnt ausdrücklich angegebene 21 Portionen ab", async () => {
    const res = await POST(makeRequest("POST", "/api/calendar", { recipeId, date: "2025-06-12", mealType: "dinner", servings: 21 }));
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/calendar", () => {
  async function planMeal(familyId = ctx.familyId, userId = ctx.user.id) {
    return prisma.mealPlan.create({
      data: { familyId, recipeId, date: new Date("2025-01-15"), servings: 2, mealType: "dinner", userId },
    });
  }

  it("changes the servings of a planned meal", async () => {
    const meal = await planMeal();
    const res = await PATCH(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings: 5 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, servings: 5 });

    const stored = await prisma.mealPlan.findUnique({ where: { id: meal.id } });
    expect(stored?.servings).toBe(5);
  });

  it("akzeptiert 20 für einen Eintrag mit mehr Portionen und lehnt 21 ab", async () => {
    const meal = await prisma.mealPlan.create({
      data: { familyId: ctx.familyId, recipeId, date: new Date("2025-01-16"), servings: 24, mealType: "dinner", userId: ctx.user.id },
    });
    const ok = await PATCH(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings: 20 }));
    expect(ok.status).toBe(200);
    expect((await prisma.mealPlan.findUnique({ where: { id: meal.id } }))?.servings).toBe(20);
    const tooMany = await PATCH(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings: 21 }));
    expect(tooMany.status).toBe(400);
  });

  it("refreshes the shopping list that covers the meal", async () => {
    const list = await prisma.shoppingList.create({
      data: { name: "Test List", startDate: new Date("2025-01-01"), endDate: new Date("2025-01-31"), familyId: ctx.familyId },
    });
    const meal = await planMeal();

    const res = await PATCH(makeRequest("PATCH", "/api/calendar", { id: meal.id, servings: 3 }));
    expect(res.status).toBe(200);
    await waitForAfterWork();
    expect(regenerateListItems).toHaveBeenCalledWith(
      ctx.familyId, list.id, expect.any(Date), expect.any(Date), expect.any(String)
    );
  });

  it.each([
    ["zero servings", { servings: 0 }],
    ["fractional servings", { servings: 2.5 }],
    ["missing servings", { servings: undefined }],
  ])("returns 400 for %s", async (_label, patch) => {
    const meal = await planMeal();
    const res = await PATCH(makeRequest("PATCH", "/api/calendar", { id: meal.id, ...patch }));
    expect(res.status).toBe(400);
    const stored = await prisma.mealPlan.findUnique({ where: { id: meal.id } });
    expect(stored?.servings).toBe(2);
  });

  it("returns 400 and leaves another family's meal alone", async () => {
    const other = await seedTestFamily(prisma);
    try {
      const otherRecipe = await prisma.recipe.create({
        data: { title: "Fremd", servings: 2, instructions: [], familyId: other.familyId, createdById: other.user.id },
      });
      const foreign = await prisma.mealPlan.create({
        data: { familyId: other.familyId, recipeId: otherRecipe.id, date: new Date("2025-01-15"), servings: 2, mealType: "dinner", userId: other.user.id },
      });

      const res = await PATCH(makeRequest("PATCH", "/api/calendar", { id: foreign.id, servings: 9 }));
      expect(res.status).toBe(400);
      const stored = await prisma.mealPlan.findUnique({ where: { id: foreign.id } });
      expect(stored?.servings).toBe(2);
    } finally {
      await cleanupTestFamily(prisma, other.familyId);
    }
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/calendar
// ---------------------------------------------------------------------------

describe("DELETE /api/calendar", () => {
  it("triggers auto-refresh when deleting a meal within active list range", async () => {
    // First create a meal plan entry to delete
    const mealPlan = await prisma.mealPlan.create({
      data: {
        familyId: ctx.familyId,
        recipeId,
        date: new Date("2025-01-15"),
        servings: 2,
        mealType: "dinner",
        userId: ctx.user.id,
      },
    });

    // Create a shopping list covering that date
    const list = await prisma.shoppingList.create({
      data: {
        name: "Test List Delete",
        startDate: new Date("2025-01-01"),
        endDate: new Date("2025-01-31"),
        familyId: ctx.familyId,
      },
    });

    vi.mocked(regenerateListItems).mockClear();

    const req = makeRequest("DELETE", "/api/calendar", undefined, { id: mealPlan.id });

    const res = await DELETE(req);
    expect(res.status).toBe(200);

    await waitForAfterWork();

    expect(regenerateListItems).toHaveBeenCalled();

    await prisma.shoppingList.delete({ where: { id: list.id } });
  });
});
