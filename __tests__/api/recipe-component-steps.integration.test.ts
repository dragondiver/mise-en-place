/**
 * Clearing stale components must not lose steps that only they hold (#419).
 * Menu imports used to keep just the first course in the flat `instructions`.
 * The model is mocked; database and validators are real.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

const pending = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      pending.push(Promise.resolve(fn()));
    },
  };
});

vi.mock("@/lib/ai", () => ({
  estimateNutrition: vi.fn().mockResolvedValue(null),
  classifyComponentsWithAI: vi.fn(),
  identifyMainIngredients: vi.fn().mockResolvedValue(null),
  profileRecipe: vi.fn().mockResolvedValue(null),
  assignStepIngredients: vi.fn().mockResolvedValue(null),
}));

import { classifyComponentsWithAI } from "@/lib/ai";
import { createRecipe, updateRecipe } from "@/lib/recipes";
import { RECIPE_LIMITS } from "@/lib/validators";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });

const suffix = Math.random().toString(36).slice(2, 8);
const ingredients = ["Suppe", "Brühe", "Braten", "Soße", "Creme", "Zucker", "Sahne"].map((name) => ({
  name: `${name} ${suffix}`,
  category: "Sonstiges",
  amount: 1,
  unit: "stueck" as const,
}));
const changed = ingredients.map((i, n) => (n === 0 ? { ...i, amount: 2 } : i));

const course = (name: string, instructions: string[]) => ({ name, ingredients: [], instructions });
/** An old menu import: the flat list holds the first course only. */
const COURSES = [
  course("Suppe", ["Suppe kochen."]),
  course("Braten", ["Braten anbraten.", " Braten schmoren. "]),
  course("Creme", ["Creme schlagen."]),
];

async function settle() {
  while (pending.length > 0) await Promise.all(pending.splice(0));
}

async function create(instructions: string[], components = COURSES, title = "Festessen") {
  const r = await createRecipe(
    { title, servings: 2, instructions, tags: [], ingredients, components, source: "imported", language: "de" },
    actor()
  );
  await settle();
  return r.id;
}

async function update(id: string, patch: Record<string, unknown>) {
  const result = await updateRecipe(id, patch as never, Object.keys(patch), actor());
  await settle();
  return result!;
}

const load = (id: string) => prisma.recipe.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

beforeEach(async () => {
  vi.mocked(classifyComponentsWithAI).mockReset().mockResolvedValue(null);
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { endsWith: suffix } } });
  await prisma.$disconnect();
});

const ALL = ["Suppe kochen.", "Braten anbraten.", "Braten schmoren.", "Creme schlagen."];

describe("updateRecipe keeps steps held only by components (#419)", () => {
  it("appends them when an ingredient changes and the form resends the flat steps", async () => {
    const id = await create(["Suppe kochen."]);
    const result = await update(id, { ingredients: changed, instructions: ["Suppe kochen."] });

    expect(result.instructions).toEqual(ALL);
    const row = await load(id);
    expect(row.instructions).toEqual(ALL);
    expect(row.components).toBeNull();
  });

  it("appends them when the caller sends ingredients only", async () => {
    const id = await create(["Suppe kochen."]);
    await update(id, { ingredients: changed });
    expect((await load(id)).instructions).toEqual(ALL);
  });

  it("does not add a step twice that the caller sent along", async () => {
    const id = await create(["Suppe kochen."]);
    await update(id, { instructions: ["Braten schmoren.", "Suppe kochen."] });
    expect((await load(id)).instructions).toEqual([
      "Braten schmoren.",
      "Suppe kochen.",
      "Braten anbraten.",
      "Creme schlagen.",
    ]);
  });

  it("does not bring back a deleted step", async () => {
    const id = await create(ALL);
    const without = ALL.filter((s) => s !== "Braten schmoren.");
    await update(id, { instructions: without });
    const row = await load(id);
    expect(row.instructions).toEqual(without);
    expect(row.components).toBeNull();
  });

  it("splits again based on the stored steps, the appended ones included", async () => {
    const id = await create(["Suppe kochen."], COURSES, "Suppe mit Braten und Creme");
    vi.mocked(classifyComponentsWithAI).mockResolvedValue([
      { name: "Suppe", ingredientIndices: [0, 1] },
      { name: "Braten", ingredientIndices: [2, 3] },
      { name: "Creme", ingredientIndices: [4, 5, 6] },
    ]);
    await update(id, { ingredients: changed });

    expect(vi.mocked(classifyComponentsWithAI).mock.calls[0][2]).toEqual(ALL);
    const parts = (await load(id)).components as { instructions: string[] }[];
    expect(parts.flatMap((p) => p.instructions)).toEqual(ALL);
  });

  it("cuts nothing off over the step limit: the components stay", async () => {
    const many = Array.from({ length: RECIPE_LIMITS.instructionsMaxCount }, (_, n) => `Schritt ${n + 1}.`);
    const id = await create(many);
    await update(id, { ingredients: changed });

    const row = await load(id);
    expect(row.instructions).toEqual(many);
    expect(row.components).toEqual(COURSES);
  });
});
