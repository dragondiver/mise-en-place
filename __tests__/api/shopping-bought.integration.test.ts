/**
 * Integration tests: ticked items are bought and do not come back when the list
 * is generated again, as long as their recipe lies ahead. Deleted items do.
 *
 * Only auth and the AI are mocked (names stay as they are).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  return { prisma: new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } }) };
});
vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  unauthorized: () => new Response(null, { status: 401 }),
}));
vi.mock("@/lib/ai", () => ({
  assignShoppingNames: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

const afterWork: Promise<unknown>[] = [];
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => unknown) => void afterWork.push(Promise.resolve(fn())),
}));

import { POST as NEW_LIST, PATCH as REFRESH } from "@/app/api/shopping/route";
import { PATCH as TICK, DELETE as REMOVE } from "@/app/api/shopping/[id]/items/route";
import { POST as ADD_MEAL, DELETE as REMOVE_MEAL } from "@/app/api/calendar/route";
import { requireFamily } from "@/lib/auth-helpers";
import { assignShoppingNames } from "@/lib/ai";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
const suffix = Math.random().toString(36).slice(2, 8);
const TOMATO = `Boughttomate${suffix}`;
const EGG = `Boughtei${suffix}`;
const ONION = `Boughtzwiebel${suffix}`;

let ctx: TestContext;
let listId: string;
let recipe1: string;
let recipe2: string;

// March 2026: Monday the 2nd, Sunday the 8th.
const date = (d: number) => `2026-03-${String(d).padStart(2, "0")}`;

async function recipe(title: string, ingredients: [string, number, "g" | "stueck"][]) {
  const { id } = await prisma.recipe.create({
    data: { title, servings: 2, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
  });
  for (const [name, amount, unit] of ingredients) {
    const ingredient = await prisma.ingredient.upsert({ where: { name }, update: {}, create: { name } });
    await prisma.recipeIngredient.create({ data: { recipeId: id, ingredientId: ingredient.id, amount, unit } });
  }
  return id;
}

async function plan(recipeId: string, d: number): Promise<string> {
  const res = await ADD_MEAL(makeRequest("POST", "/api/calendar", { recipeId, date: date(d), mealType: "dinner", servings: 2 }));
  expect(res.status).toBe(201);
  await Promise.all(afterWork.splice(0));
  return (await res.json()).id;
}

async function newList(from: number, to: number) {
  const res = await NEW_LIST(makeRequest("POST", "/api/shopping", { name: "W", startDate: date(from), endDate: date(to) }));
  expect(res.status).toBe(201);
  listId = (await res.json()).id;
}

const refresh = async () =>
  expect((await REFRESH(makeRequest("PATCH", `/api/shopping?id=${listId}`, {}))).status).toBe(200);

async function items() {
  return prisma.shoppingItem.findMany({
    where: { shoppingListId: listId },
    include: { ingredient: true },
    orderBy: [{ ingredient: { name: "asc" } }, { checked: "desc" }],
  });
}
const show = (all: Awaited<ReturnType<typeof items>>) =>
  all.map((i) => `${i.ingredient.name.replace(suffix, "").replace("Bought", "")} ${Number(i.amount)} ${i.unit}`);
const open = async () => show((await items()).filter((i) => !i.checked));
const bought = async () => show((await items()).filter((i) => i.checked));

const params = () => ({ params: Promise.resolve({ id: listId }) });
/** Goes shopping: ticks every open row, or only the named one. */
async function buy(name?: string) {
  for (const item of await items()) {
    if (item.checked || (name && item.ingredient.name !== name)) continue;
    const res = await TICK(makeRequest("PATCH", `/api/shopping/${listId}/items`, { itemId: item.id, checked: true }), params());
    expect(res.status).toBe(200);
  }
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  recipe1 = await recipe("Recipe 1", [[TOMATO, 900, "g"], [EGG, 4, "stueck"]]);
  recipe2 = await recipe("Recipe 2", [[TOMATO, 500, "g"], [ONION, 2, "stueck"]]);
});
beforeEach(async () => {
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.mealPlan.deleteMany({ where: { familyId: ctx.familyId } });
});
afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { endsWith: suffix } } });
  await prisma.$disconnect();
});

describe("bought items", () => {
  it("recipe 1 for Sunday, shopping on Tuesday, recipe 2 for Saturday, shopping on Wednesday", async () => {
    await plan(recipe1, 8);
    await newList(3, 9);
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
    await buy();

    // The calendar refreshes the list by itself.
    await plan(recipe2, 7);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);

    // Wednesday: a new list from today on says the same.
    await newList(4, 10);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
    expect(await bought()).toEqual(["ei 4 stueck", "tomate 900 g"]);
    await buy();
    await refresh();
    expect(await open()).toEqual([]);

    // Sunday: Saturday's recipe is cooked, today's is still ahead.
    await newList(8, 14);
    expect(await open()).toEqual([]);

    // Recipe 1 again next week: Sunday's purchase was for Sunday.
    await plan(recipe1, 12);
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
    await newList(9, 15);
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
    expect(await bought()).toEqual([]);
  });

  it("ticked rows survive repeated refreshes and are not listed again", async () => {
    await plan(recipe1, 4);
    await newList(2, 8);
    await buy(TOMATO);
    await refresh();
    await refresh();
    expect(await open()).toEqual(["ei 4 stueck"]);
    expect(await bought()).toEqual(["tomate 900 g"]);
  });

  it("deleted rows come back", async () => {
    await plan(recipe1, 4);
    await newList(2, 8);
    const egg = (await items()).find((i) => i.ingredient.name === EGG)!;
    expect((await REMOVE(makeRequest("DELETE", `/api/shopping/${listId}/items?itemId=${egg.id}`), params())).status).toBe(200);
    expect(await open()).toEqual(["tomate 900 g"]);
    await refresh();
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
  });

  it("moving a meal does not list its ingredients again", async () => {
    const meal = await plan(recipe1, 4);
    await newList(2, 8);
    await buy();
    await REMOVE_MEAL(makeRequest("DELETE", `/api/calendar?id=${meal}`));
    await Promise.all(afterWork.splice(0));
    await plan(recipe1, 6);
    expect(await open()).toEqual([]);
  });

  it("a dropped meal does not hide the ingredients of another recipe, nor of itself later on", async () => {
    const meal = await plan(recipe1, 6);
    await newList(2, 8);
    await buy();
    await REMOVE_MEAL(makeRequest("DELETE", `/api/calendar?id=${meal}`));
    await Promise.all(afterWork.splice(0));
    // Same week, same list.
    await plan(recipe2, 7);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
    // The same on a new list, and the dropped recipe is back the week after.
    await newList(4, 8);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
    await plan(recipe1, 12);
    await newList(9, 15);
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
  });

  it("a dropped meal does not fill up what another recipe needs more of", async () => {
    const meal = await plan(recipe1, 6);
    await newList(2, 8);
    await buy();
    await REMOVE_MEAL(makeRequest("DELETE", `/api/calendar?id=${meal}`));
    await Promise.all(afterWork.splice(0));
    await plan(recipe2, 7);
    await buy();
    // Recipe 2 a second time that week.
    await plan(recipe2, 5);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
    await newList(4, 8);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
    expect(await bought()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
  });

  it.each([[0, "stueck"], [2000, "g"]] as const)("%d %s ticked by hand do not hide what a recipe needs", async (amount, unit) => {
    await newList(2, 8);
    const ingredient = await prisma.ingredient.findUniqueOrThrow({ where: { name: TOMATO } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: ingredient.id, amount, unit, isManual: true, checked: true },
    });
    await plan(recipe1, 6);
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
    await newList(4, 10);
    expect(await open()).toEqual(["ei 4 stueck", "tomate 900 g"]);
  });

  it("of a row with a part added by hand, only the recipe's part counts", async () => {
    await plan(recipe1, 4);
    await newList(2, 8);
    await prisma.shoppingItem.updateMany({
      where: { shoppingListId: listId, ingredient: { name: TOMATO } },
      data: { amount: 1900, manualAmount: 1000 },
    });
    await buy();
    await plan(recipe2, 5);
    expect(await open()).toEqual(["tomate 500 g", "zwiebel 2 stueck"]);
  });

  it("a shorter list in between does not forget what was bought for later days", async () => {
    await plan(recipe1, 12);
    await newList(2, 15);
    await buy();
    await newList(3, 5);
    expect(await open()).toEqual([]);
    await newList(4, 13);
    expect(await open()).toEqual([]);
  });

  it("a row ticked while the model is running stays bought", async () => {
    await plan(recipe1, 4);
    await newList(2, 8);
    vi.mocked(assignShoppingNames).mockImplementationOnce(async () => {
      await buy(TOMATO);
      return [];
    });
    await refresh();
    expect(vi.mocked(assignShoppingNames)).toHaveBeenCalled();
    expect(await open()).toEqual(["ei 4 stueck"]);
    expect(await bought()).toEqual(["tomate 900 g"]);
  });
});
