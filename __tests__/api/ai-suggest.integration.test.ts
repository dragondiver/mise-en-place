/**
 * Integration tests for GET /api/ai/suggest
 *
 * Recipes with a meal plan entry from the last 14 days on (cooked recently or
 * already planned) must not be suggested. Only auth and prisma wiring are
 * mocked — DB is real.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  return { prisma: new PrismaClient({ adapter }) };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
}));

import { GET } from "@/app/api/ai/suggest/route";
import { requireFamily } from "@/lib/auth-helpers";
import { berlinDateString } from "@/lib/kd-today";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;

function dayOffset(days: number): Date {
  const d = new Date(berlinDateString());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

async function recipeWithMeal(title: string, offsetDays: number | null) {
  const recipe = await prisma.recipe.create({
    data: {
      title,
      servings: 2,
      instructions: [],
      familyId: ctx.familyId,
      createdById: ctx.user.id,
    },
  });
  if (offsetDays !== null) {
    await prisma.mealPlan.create({
      data: {
        date: dayOffset(offsetDays),
        mealType: "dinner",
        recipeId: recipe.id,
        userId: ctx.user.id,
        familyId: ctx.familyId,
      },
    });
  }
  return recipe.id;
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("GET /api/ai/suggest", () => {
  it("schließt Rezepte mit Eintrag der letzten 14 Tage oder in der Zukunft aus", async () => {
    const old = await recipeWithMeal("Vor 20 Tagen", -20);
    const recent = await recipeWithMeal("Vor 5 Tagen", -5);
    const planned = await recipeWithMeal("In 7 Tagen", 7);
    const never = await recipeWithMeal("Nie geplant", null);

    const res = await GET();
    expect(res.status).toBe(200);
    const ids = ((await res.json()) as { id: string }[]).map((r) => r.id);

    expect(ids).toContain(old);
    expect(ids).toContain(never);
    expect(ids).not.toContain(recent);
    expect(ids).not.toContain(planned);
  });
});
