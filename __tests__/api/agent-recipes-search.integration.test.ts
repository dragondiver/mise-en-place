/**
 * Integration tests für die Rezeptsuche der Sprachgeräte (#159):
 * GET /api/agent/recipes und GET /api/agent/recipes/[id]/similar.
 *
 * Nur die Agenten-Auth ist gemockt (externe Grenze). Suche und DB sind echt.
 * Der Block „Vertrag“ hält die Antwortform fest, auf die sich Elektra,
 * Telefon und Küchen-Display verlassen (docs/agent-api.md).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  return { prisma: new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) };
});

vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));

import { GET as SEARCH } from "@/app/api/agent/recipes/route";
import { GET as SIMILAR } from "@/app/api/agent/recipes/[id]/similar/route";
import { requireAgentAuth } from "@/lib/agent-auth";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let fremd: TestContext;
const ids: Record<string, string> = {};

type Extra = {
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  caloriesPerServing?: number;
  proteinPerServing?: number;
  fiberPerServing?: number;
};

async function recipe(c: TestContext, title: string, mainIngredients: string[], extra: Extra = {}) {
  const r = await prisma.recipe.create({
    data: { title, instructions: [], familyId: c.familyId, createdById: c.user.id, mainIngredients, ...extra },
  });
  return r.id;
}

// GET mit roher Query, damit auch wiederholte Parameter (filter=a&filter=b) gehen.
const search = (query = "") => SEARCH(makeRequest("GET", `/api/agent/recipes${query ? `?${query}` : ""}`));
const similar = (id: string) =>
  SIMILAR(makeRequest("GET", `/api/agent/recipes/${id}/similar`), { params: Promise.resolve({ id }) });
const titles = (body: { recipes: { title: string }[] }) => body.recipes.map((r) => r.title);

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  fremd = await seedTestFamily(prisma);
  // Coq: viel Eiweiß (40 g * 4 / 500 kcal = 32 %), lang. Curry: viel Eiweiß, schnell.
  ids.coq = await recipe(ctx, "Coq au Riesling", ["Hähnchen", "Kartoffel"], {
    prepTime: 20, cookTime: 70, servings: 4, caloriesPerServing: 500, proteinPerServing: 40, fiberPerServing: 4,
  });
  ids.curry = await recipe(ctx, "Hähnchen-Curry", ["Hähnchen", "Kokosmilch"], {
    prepTime: 10, cookTime: 15, servings: 2, caloriesPerServing: 400, proteinPerServing: 30, fiberPerServing: 2,
  });
  // Dal: schnell und ballaststoffreich (15 g / 450 kcal), wenig Eiweiß.
  ids.dal = await recipe(ctx, "Linsen-Dal", ["Linsen", "Tomate"], {
    prepTime: 10, cookTime: 20, servings: 3, caloriesPerServing: 450, proteinPerServing: 18, fiberPerServing: 15,
  });
  ids.pasta = await recipe(ctx, "Rauchige Pasta", ["Aubergine", "Nudeln"], { prepTime: 15 });
  ids.parmigiana = await recipe(ctx, "Parmigiana", ["Aubergine", "Mozzarella"], { prepTime: 30, cookTime: 45 });
  ids.suppe = await recipe(ctx, "Hühnersuppe", [], { prepTime: 15, cookTime: 60 });
  ids.salat = await recipe(ctx, "Gurkensalat", ["Gurke"], { prepTime: 10, cookTime: 0 });
  ids.fremd = await recipe(fremd, "Fremdes Hähnchen", ["Hähnchen"], { prepTime: 5, cookTime: 5 });
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, fremd.familyId);
  await prisma.$disconnect();
});

beforeEach(() => {
  vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
});

describe("GET /api/agent/recipes", () => {
  it("antwortet ohne gültiges Secret mit 401", async () => {
    vi.mocked(requireAgentAuth).mockResolvedValueOnce(null);
    expect((await search("q=Huhn")).status).toBe(401);
  });

  it("findet wie das Suchfeld: Huhn über das Synonym, nur in der eigenen Familie", async () => {
    const body = await (await search("q=Huhn")).json();
    // Hähnchen-Eintrag mit beiden Rezepten, die Suppe ohne Hauptzutaten über den Titel.
    // Nach Relevanz (#316): Hähnchen steht auch im Titel des Currys, die Suppe trifft nur über den Titel.
    expect(titles(body)).toEqual(["Hähnchen-Curry", "Coq au Riesling", "Hühnersuppe"]);
    expect(body.recipes.map((r: { id: string }) => r.id)).not.toContain(ids.fremd);
  });

  it("verzeiht Tippfehler in der Hauptzutat", async () => {
    expect(titles(await (await search("q=Auberine")).json())).toEqual(["Parmigiana", "Rauchige Pasta"]);
  });

  it("filtert nach proteinreich, ballaststoffreich und schnell, zusammen mit UND", async () => {
    expect(titles(await (await search("filter=proteinRich")).json())).toEqual(["Coq au Riesling", "Hähnchen-Curry"]);
    expect(titles(await (await search("filter=fiberRich")).json())).toEqual(["Linsen-Dal"]);
    expect(titles(await (await search("filter=quick&limit=20")).json())).toEqual(["Gurkensalat", "Hähnchen-Curry", "Linsen-Dal"]);
    expect(titles(await (await search("filter=proteinRich,quick")).json())).toEqual(["Hähnchen-Curry"]);
    expect(titles(await (await search("filter=proteinRich&filter=quick")).json())).toEqual(["Hähnchen-Curry"]);
    expect(titles(await (await search("q=Huhn&filter=quick")).json())).toEqual(["Hähnchen-Curry"]);
  });

  it("liefert ohne limit höchstens 5, total zählt alle Treffer", async () => {
    const body = await (await search()).json();
    expect(body.total).toBe(7);
    expect(titles(body)).toEqual(["Coq au Riesling", "Gurkensalat", "Hähnchen-Curry", "Hühnersuppe", "Linsen-Dal"]);
    const two = await (await search("limit=2")).json();
    expect(two.total).toBe(7);
    expect(two.recipes).toHaveLength(2);
    expect((await (await search("limit=20")).json()).recipes).toHaveLength(7);
  });

  it("sortiert nach Relevanz, bevor auf limit gekürzt wird (#316)", async () => {
    const early = await recipe(ctx, "Aprikosenkuchen", []);
    const late = await recipe(ctx, "Zwetschgen Kuchen", []);
    try {
      // Das ganze Wort "Kuchen" im Titel schlägt "Kuchen" mitten im Wort, auch wenn der Titel alphabetisch hinten liegt.
      const body = await (await search("q=Kuchen&limit=1")).json();
      expect(body.total).toBe(2);
      expect(titles(body)).toEqual(["Zwetschgen Kuchen"]);
      expect(titles(await (await search("q=Kuchen")).json())).toEqual(["Zwetschgen Kuchen", "Aprikosenkuchen"]);
    } finally {
      await prisma.recipe.deleteMany({ where: { id: { in: [early, late] } } });
    }
  });

  it("Füllwörter und kurze Wörter fallen weg, ein einzelnes kurzes Wort findet nicht alles (#316)", async () => {
    expect(titles(await (await search("q=Coq und Riesling")).json())).toEqual(["Coq au Riesling"]);
    expect((await (await search("q=n")).json()).total).toBe(0);
  });

  it("leere Trefferliste ist kein Fehler", async () => {
    const res = await search("q=Schokoladenkuchen");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ total: 0, recipes: [] });
  });

  it.each([
    ["limit=0", /limit/],
    ["limit=21", /limit/],
    ["limit=abc", /limit/],
    ["limit=2.5", /limit/],
    ["limit=", /limit/],
    ["filter=vegan", /unknown filter "vegan".*proteinRich, fiberRich, quick/],
    ["filter=notCookedRecently", /unknown filter/],
    [`q=${"a".repeat(201)}`, /q must be at most 200/],
  ])("antwortet bei %s mit 400 und sagt, was falsch ist", async (query, message) => {
    const res = await search(query);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(message);
  });
});

describe("GET /api/agent/recipes/[id]/similar", () => {
  it("antwortet ohne gültiges Secret mit 401", async () => {
    vi.mocked(requireAgentAuth).mockResolvedValueOnce(null);
    expect((await similar(ids.coq)).status).toBe(401);
  });

  it("liefert dieselbe Ähnlichkeit wie /api/recipes/[id]/similar, ohne fremde Familie", async () => {
    const body = await (await similar(ids.coq)).json();
    expect(body.recipes.map((r: { title: string; shared: string[] }) => [r.title, r.shared])).toEqual([
      ["Hähnchen-Curry", ["Hähnchen"]],
    ]);
  });

  it("antwortet bei einem Rezept der fremden Familie und bei unbekannter ID mit 404", async () => {
    expect((await similar(ids.fremd)).status).toBe(404);
    expect((await similar("gibt-es-nicht")).status).toBe(404);
  });
});

describe("Vertrag der Antwortform (docs/agent-api.md)", () => {
  const SUMMARY_KEYS = ["id", "mainIngredients", "servings", "title", "totalMinutes"];

  it("Suche: { total, recipes: [{ id, title, mainIngredients, totalMinutes, servings }] }", async () => {
    const body = await (await search("q=Huhn")).json();
    expect(Object.keys(body).sort()).toEqual(["recipes", "total"]);
    expect(typeof body.total).toBe("number");
    for (const r of body.recipes) expect(Object.keys(r).sort()).toEqual(SUMMARY_KEYS);
    // Reihenfolge ist Relevanz (#316), nicht Titel: das Rezept über die ID suchen.
    expect(body.recipes.find((r: { id: string }) => r.id === ids.coq)).toEqual({
      id: ids.coq,
      title: "Coq au Riesling",
      mainIngredients: ["Hähnchen", "Kartoffel"],
      totalMinutes: 90,
      servings: 4,
    });
  });

  it("Gesamtzeit ist null, wenn eine der beiden Zeiten fehlt, 0 Minuten Kochen zählen", async () => {
    const body = await (await search("q=Aubergine")).json();
    expect(body.recipes.find((r: { id: string }) => r.id === ids.pasta).totalMinutes).toBeNull();
    const salat = await (await search("q=Gurke")).json();
    expect(salat.recipes[0].totalMinutes).toBe(10);
  });

  it("Ähnliche: { recipes: [{ …Kurzform, shared }] }", async () => {
    const body = await (await similar(ids.coq)).json();
    expect(Object.keys(body)).toEqual(["recipes"]);
    expect(body.recipes[0]).toEqual({
      id: ids.curry,
      title: "Hähnchen-Curry",
      mainIngredients: ["Hähnchen", "Kokosmilch"],
      totalMinutes: 25,
      servings: 2,
      shared: ["Hähnchen"],
    });
  });

  it("Fehler: { error: string }", async () => {
    const body = await (await search("limit=99")).json();
    expect(Object.keys(body)).toEqual(["error"]);
    expect(typeof body.error).toBe("string");
  });
});
