/**
 * Integration test für das Kochbuch am Küchen-Display (#349): GET /api/kd/recipes?liste=kochbuch
 * gegen eine echte Datenbank. Nur Auth ist gemockt.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  return { prisma: new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  badRequest: (m: string) => new Response(JSON.stringify({ error: m }), { status: 400 }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

import { GET as LIST } from "@/app/api/kd/recipes/route";
import { requireFamily } from "@/lib/auth-helpers";
import { berlinMonth } from "@/lib/cuisines";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let other: TestContext;
const ids: Record<string, string> = {};

async function recipe(c: TestContext, title: string, extra: Record<string, unknown> = {}) {
  const r = await prisma.recipe.create({
    data: { title, instructions: [], familyId: c.familyId, createdById: c.user.id, servings: 4, ...extra },
  });
  return r.id;
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  other = await seedTestFamily(prisma);
  const now = berlinMonth();
  const fremdeMonate = [(now % 12) + 1];
  ids.gulasch = await recipe(ctx, "Gulasch", { cuisine: "deutsch", diet: "fleisch", seasonMonths: fremdeMonate });
  ids.spargel = await recipe(ctx, "Spargelsuppe", { cuisine: "deutsch", diet: "vegetarisch", seasonMonths: [now], prepTime: 10, cookTime: 20 });
  ids.dal = await recipe(ctx, "Dal", { cuisine: "indisch", diet: "vegan", seasonMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
  ids.unbeurteilt = await recipe(ctx, "Noch ohne Urteil");
  ids.fremd = await recipe(other, "Fremdes Rezept", { cuisine: "griechisch", diet: "vegan" });
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, other.familyId);
  await prisma.$disconnect();
});

beforeEach(() => {
  vi.mocked(requireFamily).mockResolvedValue(ctx.user as never);
});

async function kochbuch(params: Record<string, string> = {}) {
  const res = await LIST(makeRequest("GET", "/api/kd/recipes", undefined, { liste: "kochbuch", ...params }));
  return { status: res.status, body: (await res.json()) as { mode: string; recipes: Array<{ id: string; title: string; minutes: number | null }>; cuisines: string[] } };
}

describe("GET /api/kd/recipes?liste=kochbuch", () => {
  it("ohne Filter: alle Rezepte der Familie, flach nach Titel, auch die ohne Urteil", async () => {
    const { status, body } = await kochbuch();
    expect(status).toBe(200);
    expect(body.mode).toBe("kochbuch");
    expect(body.recipes.map((r) => r.title)).toEqual(["Dal", "Gulasch", "Noch ohne Urteil", "Spargelsuppe"]);
    expect(body.recipes.find((r) => r.id === ids.spargel)!.minutes).toBe(30);
  });

  it("nennt die Küchen mit Rezepten in der festen Reihenfolge, ohne die der fremden Familie", async () => {
    expect((await kochbuch()).body.cuisines).toEqual(["deutsch", "indisch"]);
  });

  it("vegetarisch zeigt auch vegane Rezepte, nicht Fleisch und nicht Unbeurteiltes", async () => {
    expect((await kochbuch({ filter: "vegetarian" })).body.recipes.map((r) => r.title)).toEqual(["Dal", "Spargelsuppe"]);
  });

  it("vegan zeigt nur vegane Rezepte", async () => {
    expect((await kochbuch({ filter: "vegan" })).body.recipes.map((r) => r.title)).toEqual(["Dal"]);
  });

  it("gerade Saison zeigt die Rezepte, deren Monate den heutigen enthalten", async () => {
    expect((await kochbuch({ filter: "inSeason" })).body.recipes.map((r) => r.title)).toEqual(["Dal", "Spargelsuppe"]);
  });

  it("Filter und Küche wirken zusammen", async () => {
    expect((await kochbuch({ filter: "vegetarian,inSeason", kueche: "deutsch" })).body.recipes.map((r) => r.title)).toEqual(["Spargelsuppe"]);
    expect((await kochbuch({ filter: "vegan", kueche: "deutsch" })).body.recipes).toEqual([]);
  });

  it("die Küchenzeile bleibt bei gesetzten Filtern gleich", async () => {
    expect((await kochbuch({ filter: "vegan" })).body.cuisines).toEqual(["deutsch", "indisch"]);
  });

  it("ein unbekannter Filter oder eine unbekannte Küche ist ein Fehler", async () => {
    expect((await kochbuch({ filter: "proteinRich" })).status).toBe(400);
    expect((await kochbuch({ filter: "vegan,quatsch" })).status).toBe(400);
    expect((await kochbuch({ kueche: "marsianisch" })).status).toBe(400);
  });

  it("verlangt Anmeldung", async () => {
    vi.mocked(requireFamily).mockResolvedValue(null);
    expect((await kochbuch()).status).toBe(401);
  });
});
