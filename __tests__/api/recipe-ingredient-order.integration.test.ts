/**
 * Integration tests: Reihenfolge der Zutaten (#231).
 *
 * Die Zutaten eines Rezepts kamen ohne ORDER BY aus der Datenbank. Jetzt
 * tragen sie `position` und kommen an allen Lesestellen in dieser Reihenfolge.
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
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("@/lib/ai", () => ({ estimateNutrition: vi.fn().mockResolvedValue(null) }));

import { POST } from "@/app/api/recipes/route";
import { GET, PUT } from "@/app/api/recipes/[id]/route";
import { getRecipe } from "@/lib/recipes";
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
const zutat = (name: string) => ({ name, amount: 1, unit: "stueck", category: "Sonstiges" });
// Namen bewusst nicht alphabetisch, damit weder Name noch id die Reihenfolge erklärt.
const ERSTE = ["Quark", "Zimt", "Apfel", "Mehl", "Butter"];
const ZWEITE = ["Butter", "Quark", "Mehl", "Zimt", "Apfel"];

const namen = (r: { ingredients: { ingredient: { name: string } }[] }) =>
  r.ingredients.map((i) => i.ingredient.name);

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("Reihenfolge der Zutaten", () => {
  it("bleibt beim Anlegen erhalten und wird beim Speichern umsortiert", async () => {
    const created = await POST(
      makeRequest("POST", "/api/recipes", {
        title: "Reihenfolge",
        instructions: ["Mischen"],
        ingredients: ERSTE.map(zutat),
        source: "manual",
      }),
    );
    expect(created.status).toBe(201);
    const { id } = await created.json();

    // position wird als 0..n-1 gesetzt
    const rows = await prisma.recipeIngredient.findMany({
      where: { recipeId: id },
      orderBy: { position: "asc" },
      include: { ingredient: true },
    });
    expect(rows.map((r) => r.position)).toEqual([0, 1, 2, 3, 4]);
    expect(rows.map((r) => r.ingredient.name)).toEqual(ERSTE);

    // Lesestelle 1: GET /api/recipes/[id]
    const get1 = await (await GET(makeRequest("GET", `/api/recipes/${id}`), params(id))).json();
    expect(namen(get1)).toEqual(ERSTE);

    // Umsortiert speichern
    const put = await PUT(
      makeRequest("PUT", `/api/recipes/${id}`, { ingredients: ZWEITE.map(zutat) }),
      params(id),
    );
    expect(put.status).toBe(200);
    expect(namen(await put.json())).toEqual(ZWEITE);

    const get2 = await (await GET(makeRequest("GET", `/api/recipes/${id}`), params(id))).json();
    expect(namen(get2)).toEqual(ZWEITE);

    // Lesestelle 2: gemeinsamer Leser aus lib/recipes (Agent, MCP, Kochansicht)
    const lib = await getRecipe(id, { userId: ctx.user.id, familyId: ctx.familyId });
    expect(namen(lib!)).toEqual(ZWEITE);
  });

  it("sortiert bei gleicher position nach id, damit die Ausgabe stabil ist", async () => {
    const r = await prisma.recipe.create({
      data: { title: "Gleichstand", instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
    });
    const ing = await Promise.all(
      ["G1", "G2", "G3"].map((name) => prisma.ingredient.upsert({ where: { name }, update: {}, create: { name } })),
    );
    // Vorgabewert position = 0 für alle, wie bei Zeilen von altem Code
    for (const [i, id] of ["c", "a", "b"].entries()) {
      await prisma.recipeIngredient.create({
        data: { id: `${r.id}-${id}`, recipeId: r.id, ingredientId: ing[i].id, amount: 1, unit: "stueck" },
      });
    }
    const lib = await getRecipe(r.id, { userId: ctx.user.id, familyId: ctx.familyId });
    expect(lib!.ingredients.map((i) => i.id.slice(-1))).toEqual(["a", "b", "c"]);
  });
});
