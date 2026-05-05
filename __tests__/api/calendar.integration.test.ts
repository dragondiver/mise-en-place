/**
 * Integration tests for POST/DELETE /api/calendar
 *
 * Tests meal plan mutations and auto-refresh of the active shopping list.
 * Only auth and shopping lib are mocked — DB is real.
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

// Mock generateItemsForList so we can assert it was called without real AI
vi.mock("@/lib/shopping", () => ({
  generateItemsForList: vi.fn().mockResolvedValue(undefined),
}));

import { POST, DELETE } from "@/app/api/calendar/route";
import { requireFamily } from "@/lib/auth-helpers";
import { generateItemsForList } from "@/lib/shopping";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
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
  vi.mocked(generateItemsForList).mockClear();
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
    const res = await POST(req as any);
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

    const res = await POST(req as any);
    expect(res.status).toBe(201);

    // Give the fire-and-forget enough time — it does a real DB call + mock function call
    await new Promise((resolve) => setTimeout(resolve, 2000));

    expect(generateItemsForList).toHaveBeenCalledWith(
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

    const res = await POST(req as any);
    expect(res.status).toBe(201);

    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(generateItemsForList).not.toHaveBeenCalled();
  });

  it("does NOT trigger auto-refresh when no shopping list exists", async () => {
    const req = makeRequest("POST", "/api/calendar", {
      recipeId,
      date: "2025-01-15",
      mealType: "dinner",
      servings: 2,
    });

    const res = await POST(req as any);
    expect(res.status).toBe(201);

    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(generateItemsForList).not.toHaveBeenCalled();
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

    vi.mocked(generateItemsForList).mockClear();

    const req = makeRequest("DELETE", "/api/calendar", undefined, { id: mealPlan.id });

    const res = await DELETE(req as any);
    expect(res.status).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 2000));

    expect(generateItemsForList).toHaveBeenCalled();

    await prisma.shoppingList.delete({ where: { id: list.id } });
  });
});
