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

// Prevent real AI calls — generateItemsForList returns early if no meals
vi.mock("@/lib/ai", () => ({
  aggregateShoppingIngredients: vi.fn().mockResolvedValue([]),
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
  extractShoppingItemsWithAI: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

import { POST, PATCH } from "@/app/api/shopping/route";
import { POST as SCAN } from "@/app/api/shopping/scan/route";
import { requireFamily } from "@/lib/auth-helpers";
import { extractShoppingItemsWithAI, categorizeIngredients } from "@/lib/ai";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

// Use a past date range so generateItemsForList returns early (no meals)
const RANGE = { startDate: "2020-01-01", endDate: "2020-01-07" };

describe("POST /api/shopping — one list enforcement", () => {
  afterEach(async () => {
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  });

  it("creates a shopping list and returns 201", async () => {
    const req = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBeTruthy();
    expect(body.name).toBe("Liste A");
  });

  it("replaces an existing list when a new one is created", async () => {
    // Create first list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1);
    expect(res1.status).toBe(201);
    const { id: id1 } = await res1.json() as { id: string };

    // Create second list
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2);
    expect(res2.status).toBe(201);

    // Only one list should exist
    const lists = await prisma.shoppingList.findMany({ where: { familyId: ctx.familyId } });
    expect(lists).toHaveLength(1);
    expect(lists[0].name).toBe("Liste B");

    // Old list should be gone
    const old = await prisma.shoppingList.findUnique({ where: { id: id1 } });
    expect(old).toBeNull();
  });

  it("returns 400 for missing startDate", async () => {
    const req = makeRequest("POST", "/api/shopping", { name: "Liste", endDate: "2020-01-07" });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// POST /api/shopping/scan
// ---------------------------------------------------------------------------

describe("POST /api/shopping/scan", () => {
  it("returns 200 with items for valid input", async () => {
    vi.mocked(extractShoppingItemsWithAI).mockResolvedValueOnce([
      { name: "Milch", amount: 2, unit: "l" },
      { name: "Eier", amount: 6, unit: "stueck" },
    ]);

    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "abc123",
      mediaType: "image/jpeg",
    });

    const res = await SCAN(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(2);
    expect(body.items[0]).toMatchObject({ name: "Milch", amount: 2, unit: "l" });
  });

  it("returns 400 when imageBase64 is missing", async () => {
    const req = makeRequest("POST", "/api/shopping/scan", {
      mediaType: "image/jpeg",
    });
    const res = await SCAN(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 when mediaType is invalid", async () => {
    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "abc123",
      mediaType: "image/bmp",
    });
    const res = await SCAN(req);
    expect(res.status).toBe(400);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);

    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "abc123",
      mediaType: "image/jpeg",
    });
    const res = await SCAN(req);
    expect(res.status).toBe(401);
  });

  it("returns 502 when AI throws", async () => {
    vi.mocked(extractShoppingItemsWithAI).mockRejectedValueOnce(
      new Error("Anthropic API error")
    );

    const req = makeRequest("POST", "/api/shopping/scan", {
      imageBase64: "abc123",
      mediaType: "image/jpeg",
    });
    const res = await SCAN(req);
    expect(res.status).toBe(502);
  });
});

describe("POST /api/shopping — manual items persist", () => {
  afterEach(async () => {
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  });

  afterAll(async () => {
    await prisma.ingredient.deleteMany({
      where: {
        name: { in: ["Milch-test-persist", "Kaffee-test-checked", "Butter-test-yesterday", "Mehl-test-generated"] },
      },
    });
  });

  it("preserves today's unchecked manual items across regeneration", async () => {
    // 1. Create initial list
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1);
    expect(res1.status).toBe(201);
    const { id: listId } = await res1.json() as { id: string };

    // 2. Add a manual item directly via Prisma
    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Milch-test-persist" },
      update: {},
      create: { name: "Milch-test-persist", category: "Milchprodukte" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 2,
        unit: "l",
        isManual: true,
        // createdAt defaults to now() — today
      },
    });

    // 3. Regenerate list
    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2);
    expect(res2.status).toBe(201);
    const { id: newListId } = await res2.json() as { id: string };

    // 4. Manual item must be in new list
    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, isManual: true },
      include: { ingredient: true },
    });
    expect(items).toHaveLength(1);
    expect(items[0].ingredient.name).toBe("Milch-test-persist");
    expect(Number(items[0].amount)).toBe(2);
    expect(items[0].unit).toBe("l");
  });

  it("does not preserve checked manual items", async () => {
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1);
    const { id: listId } = await res1.json() as { id: string };

    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Kaffee-test-checked" },
      update: {},
      create: { name: "Kaffee-test-checked", category: "Sonstiges" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 1,
        unit: "packung",
        isManual: true,
        checked: true,
      },
    });

    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2);
    const { id: newListId } = await res2.json() as { id: string };

    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, isManual: true },
    });
    expect(items).toHaveLength(0);
  });

  it("preserves unchecked manual items regardless of their age", async () => {
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1);
    const { id: listId } = await res1.json() as { id: string };

    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Butter-test-yesterday" },
      update: {},
      create: { name: "Butter-test-yesterday", category: "Milchprodukte" },
    });
    // createdAt is @default(now()) and not writable via Prisma client — use raw SQL
    await prisma.$executeRawUnsafe(
      `INSERT INTO "ShoppingItem" (id, "shoppingListId", "ingredientId", amount, unit, "isManual", checked, "createdAt") VALUES (gen_random_uuid(), $1, $2, 250, 'g'::"Unit", true, false, $3)`,
      listId, ingredient.id, yesterday
    );

    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2);
    const { id: newListId } = await res2.json() as { id: string };

    // Age is deliberately not a criterion — only `checked` decides whether a
    // manual item survives regeneration. See POST /api/shopping.
    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, isManual: true },
      include: { ingredient: true },
    });
    expect(items).toHaveLength(1);
    expect(items[0].ingredient.name).toBe("Butter-test-yesterday");
  });

  it("does not preserve generated (non-manual) items", async () => {
    const req1 = makeRequest("POST", "/api/shopping", { name: "Liste A", ...RANGE });
    const res1 = await POST(req1);
    const { id: listId } = await res1.json() as { id: string };

    const ingredient = await prisma.ingredient.upsert({
      where: { name: "Mehl-test-generated" },
      update: {},
      create: { name: "Mehl-test-generated", category: "Backzutaten" },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 500,
        unit: "g",
        isManual: false,
      },
    });

    const req2 = makeRequest("POST", "/api/shopping", { name: "Liste B", ...RANGE });
    const res2 = await POST(req2);
    const { id: newListId } = await res2.json() as { id: string };

    const items = await prisma.shoppingItem.findMany({
      where: { shoppingListId: newListId, ingredient: { name: "Mehl-test-generated" } },
    });
    expect(items).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/shopping — refresh re-sorts the whole list by category
// ---------------------------------------------------------------------------

describe("PATCH /api/shopping — category refresh", () => {
  const MANUAL_NAME = "Spuelmittel-test-recat";

  async function makeListWithManualItem(category: string) {
    const res = await POST(makeRequest("POST", "/api/shopping", { name: "Liste", ...RANGE }));
    const { id: listId } = await res.json() as { id: string };

    const ingredient = await prisma.ingredient.upsert({
      where: { name: MANUAL_NAME },
      update: { category },
      create: { name: MANUAL_NAME, category },
    });
    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: 1,
        unit: "stueck",
        isManual: true,
      },
    });
    return { listId, ingredientId: ingredient.id };
  }

  afterEach(async () => {
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  });

  afterAll(async () => {
    await prisma.ingredient.deleteMany({ where: { name: MANUAL_NAME } });
  });

  it("re-sorts a manual item that was stuck in Sonstiges", async () => {
    const { listId, ingredientId } = await makeListWithManualItem("Sonstiges");

    vi.mocked(categorizeIngredients).mockResolvedValueOnce([
      { name: MANUAL_NAME, category: "Konserven & Fertigprodukte" },
    ]);

    const res = await PATCH(makeRequest("PATCH", `/api/shopping?id=${listId}`, { language: "de" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, recategorized: 1 });

    const ingredient = await prisma.ingredient.findUnique({ where: { id: ingredientId } });
    expect(ingredient?.category).toBe("Konserven & Fertigprodukte");
  });

  it("keeps the category when the AI returns nothing for an item", async () => {
    const { listId, ingredientId } = await makeListWithManualItem("Milchprodukte & Eier");

    vi.mocked(categorizeIngredients).mockResolvedValueOnce([]);

    const res = await PATCH(makeRequest("PATCH", `/api/shopping?id=${listId}`, { language: "de" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ recategorized: 0 });

    const ingredient = await prisma.ingredient.findUnique({ where: { id: ingredientId } });
    expect(ingredient?.category).toBe("Milchprodukte & Eier");
  });

  it("still succeeds when categorization fails", async () => {
    const { listId } = await makeListWithManualItem("Sonstiges");

    vi.mocked(categorizeIngredients).mockRejectedValueOnce(new Error("Anthropic API error"));

    const res = await PATCH(makeRequest("PATCH", `/api/shopping?id=${listId}`, { language: "de" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, recategorized: 0 });
  });

  it("returns 400 for an unknown list id", async () => {
    const res = await PATCH(makeRequest("PATCH", "/api/shopping?id=does-not-exist", { language: "de" }));
    expect(res.status).toBe(400);
  });
});
