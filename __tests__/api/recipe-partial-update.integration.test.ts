/**
 * Integration tests for PUT /api/recipes/[id] — Teil-Updates.
 *
 * updateRecipeSchema erbt Vorgabewerte von createRecipeSchema
 * (servings: 4, tags: [], source: "manual", language: "de"). Wer nur ein
 * Feld schickt, darf davon nichts zu spueren bekommen — sonst setzt ein
 * "aendere den Titel" still die Portionen auf 4 und die Quelle auf manuell.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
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
    new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) =>
    new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("@/lib/ai", () => ({ estimateNutrition: vi.fn().mockResolvedValue(null) }));

import { PUT } from "@/app/api/recipes/[id]/route";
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

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function legeRezeptAn() {
  const tag = await prisma.tag.upsert({
    where: { name: "schnell" },
    update: {},
    create: { name: "schnell" },
  });
  const zutat = await prisma.ingredient.upsert({
    where: { name: "Couscous" },
    update: {},
    create: { name: "Couscous", category: "Trockenware" },
  });
  return prisma.recipe.create({
    data: {
      title: "Gemüse-Couscous",
      servings: 6,
      instructions: ["Quellen lassen", "Mischen"],
      source: "ai_generated",
      language: "de",
      familyId: ctx.familyId,
      createdById: ctx.user.id,
      tags: { create: [{ tagId: tag.id }] },
      ingredients: { create: [{ amount: 250, unit: "g", ingredientId: zutat.id }] },
    },
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("PUT /api/recipes/[id] — nur ein Feld senden", () => {
  it("behält Portionen, Quelle und Sprache, wenn nur der Titel geändert wird", async () => {
    const rezept = await legeRezeptAn();

    const res = await PUT(
      makeRequest("PUT", `/api/recipes/${rezept.id}`, { title: "Neuer Titel" }),
      params(rezept.id),
    );
    expect(res.status).toBe(200);

    const nachher = await prisma.recipe.findUnique({ where: { id: rezept.id } });
    expect(nachher?.title).toBe("Neuer Titel");
    expect(nachher?.servings).toBe(6); // nicht auf den Default 4 zurück
    expect(nachher?.source).toBe("ai_generated"); // nicht auf "manual" zurück
    expect(nachher?.language).toBe("de");
  });

  it("behält die Tags, wenn das Feld gar nicht gesendet wird", async () => {
    const rezept = await legeRezeptAn();

    await PUT(
      makeRequest("PUT", `/api/recipes/${rezept.id}`, { title: "Wieder anders" }),
      params(rezept.id),
    );

    const tags = await prisma.recipeTag.findMany({ where: { recipeId: rezept.id } });
    expect(tags).toHaveLength(1);
  });

  it("löscht Tags weiterhin, wenn ausdrücklich eine leere Liste gesendet wird", async () => {
    const rezept = await legeRezeptAn();

    await PUT(
      makeRequest("PUT", `/api/recipes/${rezept.id}`, { tags: [] }),
      params(rezept.id),
    );

    const tags = await prisma.recipeTag.findMany({ where: { recipeId: rezept.id } });
    expect(tags).toHaveLength(0);
  });
});

describe("PUT /api/recipes/[id] — abgeleiteter Tag proteinreich (#208)", () => {
  async function mitNaehrwerten(protein: number, kcal: number) {
    const rezept = await legeRezeptAn();
    await prisma.recipe.update({
      where: { id: rezept.id },
      data: { proteinPerServing: protein, caloriesPerServing: kcal },
    });
    return rezept;
  }
  const tagNamen = async (recipeId: string) =>
    (await prisma.recipeTag.findMany({ where: { recipeId }, include: { tag: true } })).map((t) => t.tag.name).sort();

  it("behält proteinreich, wenn nur die Tags bearbeitet werden und die Regel erfüllt ist", async () => {
    const rezept = await mitNaehrwerten(30, 400);

    const res = await PUT(
      makeRequest("PUT", `/api/recipes/${rezept.id}`, { tags: ["schnell", "vegetarisch"] }),
      params(rezept.id),
    );
    expect(res.status).toBe(200);
    expect(await tagNamen(rezept.id)).toEqual(["proteinreich", "schnell", "vegetarisch"]);
    const body = await res.json();
    expect(body.tags.map((t: { tag: { name: string } }) => t.tag.name).sort()).toEqual(["proteinreich", "schnell", "vegetarisch"]);
  });

  it("speichert ein gesendetes proteinreich nicht, wenn die Regel nicht erfüllt ist", async () => {
    const rezept = await mitNaehrwerten(30, 900);

    await PUT(
      makeRequest("PUT", `/api/recipes/${rezept.id}`, { tags: ["proteinreich", "schnell"] }),
      params(rezept.id),
    );
    expect(await tagNamen(rezept.id)).toEqual(["schnell"]);
  });

  it("speichert ein gesendetes proteinreich nicht, wenn es keine Nährwerte gibt", async () => {
    const rezept = await legeRezeptAn();

    await PUT(
      makeRequest("PUT", `/api/recipes/${rezept.id}`, { tags: ["proteinreich"] }),
      params(rezept.id),
    );
    expect(await tagNamen(rezept.id)).toEqual([]);
  });
});

describe("PUT /api/recipes/[id] — Feld leeren (#403)", () => {
  it("null leert Beschreibung und Zeiten, Weggelassenes bleibt", async () => {
    const { id } = await legeRezeptAn();
    await prisma.recipe.update({ where: { id }, data: { description: "Alt", prepTime: 10, cookTime: 20 } });

    const res = await PUT(
      makeRequest("PUT", `/api/recipes/${id}`, { description: null, prepTime: null }),
      params(id),
    );
    expect(res.status).toBe(200);

    const r = await prisma.recipe.findUniqueOrThrow({ where: { id } });
    expect([r.description, r.prepTime, r.cookTime, r.title]).toEqual([null, null, 20, "Gemüse-Couscous"]);
  });
});
