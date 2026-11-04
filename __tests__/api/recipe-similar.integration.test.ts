/**
 * Integration test für die Tippfehler-Suche und „Ähnliche Rezepte“ (#158)
 * gegen eine echte Datenbank mit pg_trgm. Nur Auth ist gemockt.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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

import { GET as SIMILAR } from "@/app/api/recipes/[id]/similar/route";
import { GET as LIST } from "@/app/api/recipes/route";
import { requireFamily } from "@/lib/auth-helpers";
import { fuzzyRecipeIds, searchRecipes } from "@/lib/recipes";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let other: TestContext;
const ids: Record<string, string> = {};

async function recipe(c: TestContext, title: string, mainIngredients: string[]) {
  const r = await prisma.recipe.create({
    data: { title, instructions: [], familyId: c.familyId, createdById: c.user.id, mainIngredients },
  });
  return r.id;
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  other = await seedTestFamily(prisma);
  ids.auflauf = await recipe(ctx, "Auflauf mit Kürbis", ["Kürbis"]);
  ids.aubergine = await recipe(ctx, "Gebackene Auberginen mit Walnuss-Füllung", ["Aubergine", "Walnuss"]);
  ids.pasta = await recipe(ctx, "Rauchige Pasta", ["Aubergine", "Nudeln"]);
  ids.linsen = await recipe(ctx, "Einfache Kokossuppe", ["Linsen", "Kokosmilch"]);
  ids.coq = await recipe(ctx, "Coq au Riesling", ["Hähnchen", "Kartoffel"]);
  ids.fremd = await recipe(other, "Fremder Auflauf mit Kürbis", ["Kürbis", "Aubergine"]);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, other.familyId);
  await prisma.$disconnect();
});

describe("Tippfehler-Suche", () => {
  const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });

  it("findet umgestellte Wörter aus dem Issue: Kürbisauflauf → Auflauf mit Kürbis, nur in der eigenen Familie", async () => {
    expect(await fuzzyRecipeIds("Kürbisauflauf", ctx.familyId)).toEqual([ids.auflauf]);
  });

  it("findet einen Tippfehler in einem Titelwort und in einer Hauptzutat", async () => {
    expect(await fuzzyRecipeIds("Auberine", ctx.familyId)).toContain(ids.aubergine);
    expect(await fuzzyRecipeIds("Kokosmlich", ctx.familyId)).toContain(ids.linsen);
  });

  it("findet über Synonyme: Huhn → Hähnchen, Pasta → Nudeln", async () => {
    expect(await fuzzyRecipeIds("Huhn", ctx.familyId)).toEqual([ids.coq]);
    expect(await fuzzyRecipeIds("Pasta", ctx.familyId)).toContain(ids.pasta);
    const found = await searchRecipes("Huhn", { userId: ctx.user.id, familyId: ctx.familyId });
    expect(found.map((r) => r.id)).toEqual([ids.coq]);
  });

  it("liefert nichts bei unpassendem oder zu kurzem Suchbegriff", async () => {
    expect(await fuzzyRecipeIds("Schokoladenkuchen", ctx.familyId)).toEqual([]);
    expect(await fuzzyRecipeIds("Ei", ctx.familyId)).toEqual([]);
  });

  it("searchRecipes hängt die Tippfehler-Treffer hinter die wörtlichen, ohne Dubletten", async () => {
    const found = await searchRecipes("Kürbisauflauf", actor());
    expect(found.map((r) => r.id)).toEqual([ids.auflauf]);
    const both = await searchRecipes("Auflauf", actor());
    expect(both.filter((r) => r.id === ids.auflauf)).toHaveLength(1);
  });

  it("GET /api/recipes?search= findet auch über Tippfehler", async () => {
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
    const res = await LIST(makeRequest("GET", "/api/recipes", undefined, { search: "Kürbisauflauf" }));
    const body = await res.json();
    expect(body.map((r: { id: string }) => r.id)).toEqual([ids.auflauf]);
  });
});

describe("GET /api/recipes/[id]/similar", () => {
  const call = (id: string) =>
    SIMILAR(makeRequest("GET", `/api/recipes/${id}/similar`), { params: Promise.resolve({ id }) });

  it("antwortet ohne Login mit 401", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);
    expect((await call(ids.pasta)).status).toBe(401);
  });

  it("liefert Rezepte mit gemeinsamer Hauptzutat, nur aus der eigenen Familie", async () => {
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
    const body = await (await call(ids.pasta)).json();
    expect(body).toEqual([{ id: ids.aubergine, title: "Gebackene Auberginen mit Walnuss-Füllung", shared: ["Aubergine"] }]);
  });

  it("antwortet bei einem Rezept der fremden Familie mit 404", async () => {
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
    expect((await call(ids.fremd)).status).toBe(404);
  });
});
