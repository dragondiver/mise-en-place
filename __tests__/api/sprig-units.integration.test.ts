/**
 * zweig/stiel reach the database through both recipe APIs and come back with a
 * plural in the connector's text (#425). Real Prisma, mocked are only the two
 * kinds of auth.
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
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));
vi.mock("@/lib/ai-budget", () => ({ allowAiEnrichment: vi.fn().mockResolvedValue(false) }));

import { POST as createRecipe } from "@/app/api/recipes/route";
import { POST as createAgentRecipe } from "@/app/api/agent/recipes/route";
import { requireFamily } from "@/lib/auth-helpers";
import { requireAgentAuth } from "@/lib/agent-auth";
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
const THYMIAN = `TestThymian-${suffix}`;

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id } as never);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: THYMIAN } });
  await prisma.$disconnect();
});

const recipe = (title: string, unit: string) => ({
  title,
  servings: 4,
  instructions: ["Kochen."],
  ingredients: [{ name: THYMIAN, amount: 4, unit, category: "Gewürze & Kräuter" }],
});

async function storedUnit(title: string) {
  const row = await prisma.recipeIngredient.findFirstOrThrow({
    where: { recipe: { familyId: ctx.familyId, title } },
  });
  return row.unit;
}

describe("saving a recipe with sprigs and stems", () => {
  it("stores zweig through /api/recipes", async () => {
    const res = await createRecipe(makeRequest("POST", "/api/recipes", recipe("App", "zweig")));
    expect(res.status).toBe(201);
    expect(await storedUnit("App")).toBe("zweig");
  });

  it("stores the spelling Stiele as stiel through /api/agent/recipes", async () => {
    const res = await createAgentRecipe(makeRequest("POST", "/api/agent/recipes", recipe("Agent", "Stiele")));
    expect(res.status).toBe(201);
    expect(await storedUnit("Agent")).toBe("stiel");
  });
});
