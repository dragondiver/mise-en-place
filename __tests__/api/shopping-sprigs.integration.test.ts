/**
 * Sprigs and stems become one bunch on the shopping list (#425): weekly list,
 * refresh and hand entries. Mocked are only auth and the model (names stay
 * raw, categories empty).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));
vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));
vi.mock("@/lib/ai", () => ({
  assignShoppingNames: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

import { POST as NEW_LIST, PATCH as REFRESH } from "@/app/api/shopping/route";
import { POST as APP_ADD } from "@/app/api/shopping/[id]/items/route";
import { POST as AGENT_ADD } from "@/app/api/agent/shopping/items/route";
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
let listId: string;

const suffix = Math.random().toString(36).slice(2, 8);
const THYMIAN = `TestThymian-${suffix}`;
const DILL = `TestDill-${suffix}`;
const SALBEI = `TestSalbei-${suffix}`;
const RANGE = { startDate: "2026-04-06", endDate: "2026-04-12" };

async function rows(name: string) {
  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, ingredient: { name } },
    orderBy: [{ unit: "asc" }, { createdAt: "asc" }],
  });
  return items.map((i) => `${Number(i.amount)} ${i.unit} ${i.isManual ? "hand" : "plan"}${i.checked ? " x" : ""}`);
}

async function agentAdd(body: Record<string, unknown>) {
  const res = await AGENT_ADD(makeRequest("POST", "/api/agent/shopping/items", body));
  const json = (await res.json()) as { name: string; amount: string; unit: string };
  return { status: res.status, name: json.name, amount: json.amount, unit: json.unit };
}
const appAdd = (ingredientName: string, amount: number, unit: string) =>
  APP_ADD(makeRequest("POST", `/api/shopping/${listId}/items`, { ingredientName, amount, unit }), {
    params: Promise.resolve({ id: listId }),
  });
const refresh = async () => {
  const res = await REFRESH(makeRequest("PATCH", `/api/shopping?id=${listId}`, { language: "de" }));
  expect(res.status).toBe(200);
};
const newList = async () => {
  const res = await NEW_LIST(makeRequest("POST", "/api/shopping", { name: "Woche", ...RANGE }));
  expect(res.status).toBe(201);
  listId = (await res.json()).id;
};

async function plan(ingredients: [string, number, "zweig" | "stiel" | "bund"][]) {
  const recipe = await prisma.recipe.create({
    data: { title: "Kräuter", servings: 2, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
  });
  for (const [name, amount, unit] of ingredients) {
    const ing = await prisma.ingredient.upsert({ where: { name }, update: {}, create: { name } });
    await prisma.recipeIngredient.create({ data: { recipeId: recipe.id, ingredientId: ing.id, amount, unit } });
  }
  await prisma.mealPlan.create({
    data: {
      familyId: ctx.familyId,
      recipeId: recipe.id,
      userId: ctx.user.id,
      date: new Date("2026-04-08"),
      mealType: "dinner",
      servings: 2,
    },
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
});

beforeEach(async () => {
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.mealPlan.deleteMany({ where: { familyId: ctx.familyId } });
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { in: [THYMIAN, DILL, SALBEI] } } });
  await prisma.$disconnect();
});

describe("weekly list", () => {
  it("has one bunch for sprigs in two recipes, also after two refreshes", async () => {
    await plan([[THYMIAN, 4, "zweig"]]);
    await plan([[THYMIAN, 6, "zweig"], [DILL, 3, "stiel"]]);
    await newList();
    for (let i = 0; i < 2; i++) {
      expect(await rows(THYMIAN)).toEqual(["1 bund plan"]);
      expect(await rows(DILL)).toEqual(["1 bund plan"]);
      await refresh();
    }
    expect(await rows(THYMIAN)).toEqual(["1 bund plan"]);
  });

  it("adds nothing to a recipe's bunch", async () => {
    await plan([[DILL, 3, "stiel"]]);
    await plan([[DILL, 2, "bund"]]);
    await newList();
    await refresh();
    expect(await rows(DILL)).toEqual(["2 bund plan"]);
  });

  it("adds nothing to a hand-added bunch, through two refreshes and a new list", async () => {
    await newList();
    await appAdd(THYMIAN, 1, "bund");
    await plan([[THYMIAN, 4, "zweig"]]);
    await refresh();
    expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
    await refresh();
    expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
    await newList();
    expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
  });

  it("leaves a checked bunch alone and lists the sprigs again", async () => {
    await newList();
    await appAdd(THYMIAN, 1, "bund");
    await prisma.shoppingItem.updateMany({ where: { shoppingListId: listId }, data: { checked: true } });
    await plan([[THYMIAN, 4, "zweig"]]);
    await refresh();
    expect(await rows(THYMIAN)).toEqual(["1 bund hand x", "1 bund plan"]);
  });
});

describe("hand entries", () => {
  it("answers 201 with one bunch when there was none", async () => {
    await newList();
    expect(await agentAdd({ name: SALBEI, amount: 3, unit: "zweig" })).toEqual({
      status: 201, name: SALBEI, amount: "1", unit: "bund",
    });
    // A second request for sprigs adds nothing.
    await agentAdd({ name: SALBEI, amount: 2, unit: "stiel" });
    expect(await rows(SALBEI)).toEqual(["1 bund hand"]);
  });

  it("answers 201 with the bunch that is there and adds nothing", async () => {
    await newList();
    await appAdd(SALBEI, 2, "bund");
    expect(await agentAdd({ name: SALBEI, amount: 3, unit: "stiel" })).toEqual({
      status: 201, name: SALBEI, amount: "2", unit: "bund",
    });
    expect(await rows(SALBEI)).toEqual(["2 bund hand"]);
  });

  it("adds nothing to a recipe's bunch on the list", async () => {
    await plan([[DILL, 1, "bund"]]);
    await newList();
    await appAdd(DILL, 3, "zweig");
    expect(await rows(DILL)).toEqual(["1 bund plan"]);
  });

  it("does not read compounds: another unit stays as sent", async () => {
    await newList();
    const name = `${THYMIAN}zweige`;
    expect(await agentAdd({ name, amount: 3, unit: "stueck" })).toEqual({
      status: 201, name, amount: "3", unit: "stueck",
    });
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
    await prisma.ingredient.delete({ where: { name } });
  });

  it("adds a new bunch next to a checked one", async () => {
    await newList();
    await appAdd(SALBEI, 1, "bund");
    await prisma.shoppingItem.updateMany({ where: { shoppingListId: listId }, data: { checked: true } });
    await appAdd(SALBEI, 3, "zweig");
    expect(await rows(SALBEI)).toEqual(["1 bund hand x", "1 bund hand"]);
  });

  // The limit of #425: a bunch row does not say that it stands for sprigs, so a
  // bunch asked for later adds up, as hand entries do.
  it("counts 2 for a hand-added bunch after a week's sprig bunch, 1 after refresh", async () => {
    await plan([[THYMIAN, 4, "zweig"]]);
    await newList();
    await appAdd(THYMIAN, 1, "bund");
    expect(await rows(THYMIAN)).toEqual(["2 bund plan"]);
    for (let i = 0; i < 2; i++) {
      await refresh();
      expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
    }
  });

  it("counts 2 for a hand-added bunch after hand-added sprigs, also after refresh", async () => {
    await newList();
    await appAdd(SALBEI, 3, "zweig");
    await appAdd(SALBEI, 1, "bund");
    expect(await rows(SALBEI)).toEqual(["2 bund hand"]);
    await refresh();
    expect(await rows(SALBEI)).toEqual(["2 bund hand"]);
  });

  it("counts 2 when a recipe's bunch joins hand-added sprigs on refresh", async () => {
    await newList();
    await appAdd(DILL, 3, "zweig");
    await plan([[DILL, 1, "bund"]]);
    await refresh();
    expect(await rows(DILL)).toEqual(["2 bund plan"]);
  });
});

// A hand entry of sprigs that meets a plan row leaves a hand part behind, so
// that it survives the dish leaving the plan.
describe("hand-added sprigs on a plan row", () => {
  async function hand(name: string) {
    const rows = await prisma.shoppingItem.findMany({
      where: { shoppingListId: listId, ingredient: { name } },
    });
    return rows.map((i) => `${Number(i.amount)} ${i.unit} ${i.isManual ? "hand" : "plan"} +${Number(i.manualAmount)}`);
  }
  const removeDish = () => prisma.mealPlan.deleteMany({ where: { familyId: ctx.familyId } });
  const ways = [
    ["refresh", refresh],
    ["new list", newList],
  ] as const;

  it("answers with the stored line and does not add up repeated sprigs", async () => {
    await plan([[THYMIAN, 8, "zweig"]]);
    await newList();
    for (let i = 0; i < 2; i++) {
      expect(await agentAdd({ name: THYMIAN, amount: 4, unit: "zweig" })).toEqual({
        status: 201, name: THYMIAN, amount: "1", unit: "bund",
      });
      expect(await hand(THYMIAN)).toEqual(["1 bund plan +1"]);
    }
  });

  it.each(ways)("keeps the entry next to the week's sprigs through %s", async (_, rebuild) => {
    await plan([[THYMIAN, 8, "zweig"]]);
    await newList();
    await appAdd(THYMIAN, 4, "zweig");
    for (let i = 0; i < 2; i++) {
      await rebuild();
      expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
    }
    await removeDish();
    await rebuild();
    expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
  });

  it.each(ways)("keeps the entry when the dish goes before the first %s", async (_, rebuild) => {
    await plan([[THYMIAN, 8, "zweig"]]);
    await newList();
    await appAdd(THYMIAN, 4, "zweig");
    await removeDish();
    await rebuild();
    expect(await rows(THYMIAN)).toEqual(["1 bund hand"]);
  });

  it.each(ways)("counts one too many beside a recipe's bunch after %s, never none", async (_, rebuild) => {
    await plan([[DILL, 1, "bund"]]);
    await newList();
    await appAdd(DILL, 4, "zweig");
    expect(await hand(DILL)).toEqual(["1 bund plan +1"]);
    for (let i = 0; i < 2; i++) {
      await rebuild();
      expect(await rows(DILL)).toEqual(["2 bund plan"]);
    }
    await removeDish();
    await rebuild();
    expect(await rows(DILL)).toEqual(["1 bund hand"]);
  });
});
