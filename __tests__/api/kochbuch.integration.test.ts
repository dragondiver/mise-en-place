/**
 * Integration test for GET /api/kochbuch (#156): Zutaten-Index und Filter-Flags
 * gegen eine echte Datenbank. Nur Auth ist gemockt.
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
  unauthorized: () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
}));

import { GET } from "@/app/api/kochbuch/route";
import { requireFamily } from "@/lib/auth-helpers";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
const suffix = Math.random().toString(36).slice(2, 8);
const names = { a: `Aubergine-${suffix}`, b: `Basilikum-${suffix}`, c: `Currypulver-${suffix}` };

let ctx: TestContext;
let other: TestContext;
const ids: Record<string, string> = {};

async function recipe(
  c: TestContext,
  title: string,
  extra: Record<string, unknown>,
  ingredientIds: string[]
) {
  const r = await prisma.recipe.create({
    data: {
      title,
      instructions: [],
      familyId: c.familyId,
      createdById: c.user.id,
      ...extra,
      ingredients: { create: ingredientIds.map((ingredientId) => ({ ingredientId, amount: 1, unit: "stueck" as const })) },
    },
  });
  return r.id;
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  other = await seedTestFamily(prisma);
  const ing = await Promise.all(
    Object.values(names).map((name) => prisma.ingredient.create({ data: { name } }))
  );
  const [a, b, c] = ing.map((i) => i.id);

  // Alle Werte genau auf der Grenze: eiweiß 20 %, Ballaststoffe 3 g/100 kcal, 30 min.
  ids.grenze = await recipe(
    ctx,
    "Grenzfall",
    { caloriesPerServing: 400, proteinPerServing: 20, fiberPerServing: 12, prepTime: 10, cookTime: 20, mainIngredients: [names.c, names.a] },
    [c, a]
  );
  // Ohne Nährwerte und Zeiten: alles unbekannt.
  ids.leer = await recipe(ctx, "Ohne Angaben", {}, [b, a]);
  ids.mitZutat = await recipe(ctx, "Nur Zutat", { mainIngredients: [names.a, names.b] }, [b]);
  ids.langsam = await recipe(
    ctx,
    "Langsam",
    { caloriesPerServing: 500, proteinPerServing: 10, fiberPerServing: 2, prepTime: 20, cookTime: 60, mainIngredients: [names.b] },
    [b]
  );
  // Rezept einer fremden Familie darf nicht auftauchen.
  await recipe(other, "Fremd", { mainIngredients: [names.a] }, [a]);

  // Grenzfall kürzlich geplant, Langsam vor 10 Wochen, Ohne Angaben nie.
  const day = (d: number) => new Date(Date.now() - d * 24 * 3600 * 1000);
  await prisma.mealPlan.create({
    data: { date: day(7), mealType: "dinner", recipeId: ids.grenze, userId: ctx.user.id, familyId: ctx.familyId },
  });
  await prisma.mealPlan.create({
    data: { date: day(70), mealType: "dinner", recipeId: ids.langsam, userId: ctx.user.id, familyId: ctx.familyId },
  });
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, other.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { in: Object.values(names) } } });
  await prisma.$disconnect();
});

describe("GET /api/kochbuch", () => {
  it("antwortet ohne Login mit 401", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);
  });

  it("liefert den Index aus den Hauptzutaten, nur für die eigene Familie, und weist Rezepte ohne Urteil aus", async () => {
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
    const body = await (await GET()).json();
    expect(body.index.map((e: { name: string }) => e.name)).toEqual([names.a, names.b, names.c]);
    const byName = Object.fromEntries(
      body.index.map((e: { name: string; recipes: { title: string }[] }) => [e.name, e.recipes.map((r) => r.title)])
    );
    expect(byName[names.a]).toEqual(["Grenzfall", "Nur Zutat"]);
    expect(byName[names.b]).toEqual(["Langsam", "Nur Zutat"]);
    expect(byName[names.c]).toEqual(["Grenzfall"]);
    expect(body.unassigned.map((r: { title: string }) => r.title)).toEqual(["Ohne Angaben"]);
  });

  it("setzt die Filter-Flags: Grenzwerte ja, fehlende Werte unbekannt, nie geplant lange nicht gekocht", async () => {
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
    const { recipes } = await (await GET()).json();
    const by = Object.fromEntries(recipes.map((r: { title: string }) => [r.title, r]));
    expect(by["Grenzfall"]).toMatchObject({ proteinRich: true, fiberRich: true, quick: true, notCookedRecently: false });
    expect(by["Ohne Angaben"]).toMatchObject({ proteinRich: null, fiberRich: null, quick: null, notCookedRecently: true, lastPlanned: null });
    expect(by["Langsam"]).toMatchObject({ proteinRich: false, fiberRich: false, quick: false, notCookedRecently: true });
    expect(recipes).toHaveLength(4);
  });
});
