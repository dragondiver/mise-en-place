/**
 * Integration tests for PUT/GET /api/agent/recipes/[id]
 *
 * Der Endpunkt existiert, damit das KI-Telefon ein schon gespeichertes
 * Rezept ändern kann ("mach das nochmal, aber mit Hähnchen"), statt eine
 * zweite, fast identische Fassung anzulegen.
 *
 * Nur die Agenten-Auth ist gemockt (externe Grenze). Validator + DB sind echt.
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

vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));

// Naehrwerte kosten einen echten KI-Aufruf — hier nicht der Testgegenstand.
vi.mock("@/lib/ai", () => ({ estimateNutrition: vi.fn().mockResolvedValue(null) }));

import { GET, PUT } from "@/app/api/agent/recipes/[id]/route";
import { POST } from "@/app/api/agent/recipes/route";
import { requireAgentAuth } from "@/lib/agent-auth";
import { RECIPE_LIMITS } from "@/lib/validators";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let fremd: TestContext;

const BASISREZEPT = {
  title: "Gemüse-Couscous",
  servings: 4,
  instructions: ["Couscous quellen lassen", "Gemüse anbraten", "Alles mischen"],
  tags: ["schnell", "vegetarisch"],
  ingredients: [
    { name: "Couscous", amount: 250, unit: "g" },
    { name: "Zucchini", amount: 1, unit: "stueck" },
  ],
  source: "ai_generated" as const,
  language: "de" as const,
};

async function legeRezeptAn(): Promise<string> {
  vi.mocked(requireAgentAuth).mockResolvedValue({
    familyId: ctx.familyId,
    userId: ctx.user.id,
  });
  const res = await POST(makeRequest("POST", "/api/agent/recipes", BASISREZEPT));
  expect(res.status).toBe(201);
  return (await res.json()).id as string;
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  fremd = await seedTestFamily(prisma);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, fremd.familyId);
  await prisma.$disconnect();
});

describe("PUT /api/agent/recipes/[id]", () => {
  it("ändert das bestehende Rezept, statt ein zweites anzulegen", async () => {
    const id = await legeRezeptAn();
    const vorher = await prisma.recipe.count({ where: { familyId: ctx.familyId } });

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, {
        title: "Gemüse-Couscous mit Hähnchen",
        ingredients: [
          { name: "Couscous", amount: 250, unit: "g" },
          { name: "Zucchini", amount: 1, unit: "stueck" },
          { name: "Hähnchenbrust", amount: 300, unit: "g" },
        ],
      }),
      params(id),
    );

    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(id);

    const nachher = await prisma.recipe.count({ where: { familyId: ctx.familyId } });
    expect(nachher).toBe(vorher); // <- der eigentliche Punkt: kein Duplikat

    const gespeichert = await prisma.recipe.findUnique({
      where: { id },
      include: { ingredients: { include: { ingredient: true } } },
    });
    expect(gespeichert?.title).toBe("Gemüse-Couscous mit Hähnchen");
    expect(gespeichert?.ingredients.map((i) => i.ingredient.name).sort()).toEqual(
      ["Couscous", "Hähnchenbrust", "Zucchini"],
    );
  });

  it("leert veraltete Komponenten, wenn Zutaten sich ändern; Unverändertes lässt sie stehen (#379)", async () => {
    const id = await legeRezeptAn();
    const komponenten = [{ name: "Couscous", ingredients: [{ name: "Couscous" }], instructions: ["Quellen"] }];
    await prisma.recipe.update({ where: { id }, data: { components: komponenten } });
    const lese = async () => (await prisma.recipe.findUniqueOrThrow({ where: { id } })).components;

    // Nur Portionen und dieselben Zutaten noch einmal: nichts ist veraltet.
    const unveraendert = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { servings: 6, ingredients: BASISREZEPT.ingredients }),
      params(id),
    );
    expect(unveraendert.status).toBe(200);
    expect(await lese()).toEqual(komponenten);

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, {
        ingredients: [{ name: "Couscous", amount: 500, unit: "g" }, BASISREZEPT.ingredients[1]],
      }),
      params(id),
    );
    expect(res.status).toBe(200);
    expect(await lese()).toBeNull();
  });

  it("lässt nicht angegebene Felder unangetastet", async () => {
    const id = await legeRezeptAn();

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { servings: 6 }),
      params(id),
    );
    expect(res.status).toBe(200);

    const gespeichert = await prisma.recipe.findUnique({
      where: { id },
      include: { ingredients: true, tags: true },
    });
    expect(gespeichert?.servings).toBe(6);
    expect(gespeichert?.title).toBe("Gemüse-Couscous");
    expect(gespeichert?.ingredients).toHaveLength(2);
    expect(gespeichert?.tags).toHaveLength(2);
  });

  it("does not change or clear sourceUrl (#421)", async () => {
    const id = await legeRezeptAn();
    await prisma.recipe.update({ where: { id }, data: { sourceUrl: "https://original.com" } });

    for (const sourceUrl of ["https://other.example", null]) {
      const res = await PUT(makeRequest("PUT", `/api/agent/recipes/${id}`, { sourceUrl }), params(id));
      expect(res.status).toBe(200);
      expect((await prisma.recipe.findUnique({ where: { id } }))?.sourceUrl).toBe("https://original.com");
    }
  });

  it("ersetzt Tags vollständig, statt sie anzuhäufen", async () => {
    const id = await legeRezeptAn();

    await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { tags: ["fleisch"] }),
      params(id),
    );

    const tags = await prisma.recipeTag.findMany({
      where: { recipeId: id },
      include: { tag: true },
    });
    expect(tags.map((t) => t.tag.name)).toEqual(["fleisch"]);
  });

  it("verweigert ein Rezept einer fremden Familie mit 404", async () => {
    const id = await legeRezeptAn();

    vi.mocked(requireAgentAuth).mockResolvedValue({
      familyId: fremd.familyId,
      userId: fremd.user.id,
    });
    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { title: "Geklaut" }),
      params(id),
    );

    expect(res.status).toBe(404);
    const unberuehrt = await prisma.recipe.findUnique({ where: { id } });
    expect(unberuehrt?.title).toBe("Gemüse-Couscous");
  });

  it("antwortet ohne Agenten-Auth mit 401", async () => {
    const id = await legeRezeptAn();
    vi.mocked(requireAgentAuth).mockResolvedValue(null);

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { title: "Fremd" }),
      params(id),
    );
    expect(res.status).toBe(401);
  });

  it("weist ungültige Daten mit 400 ab", async () => {
    const id = await legeRezeptAn();

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { servings: 0 }),
      params(id),
    );
    expect(res.status).toBe(400);
  });

  it("weist eine zu lange Beschreibung mit 400 ab (#92)", async () => {
    const id = await legeRezeptAn();

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, {
        description: "a".repeat(RECIPE_LIMITS.descriptionMax + 1),
      }),
      params(id),
    );
    expect(res.status).toBe(400);
  });
});

// Ein Body, der kein JSON ist, ist ein Fehler des Aufrufers: 400 mit einem
// Satz, wie bei den Suchparametern, keine 500 (#197).
describe("Body ist kein JSON", () => {
  function kaputt(method: "POST" | "PUT", path: string) {
    return new Request(`http://localhost${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: '{"title": "Gemüse-Couscous",',
    }) as unknown as Parameters<typeof POST>[0];
  }

  it("POST /api/agent/recipes antwortet mit 400 und legt nichts an", async () => {
    vi.mocked(requireAgentAuth).mockResolvedValue({
      familyId: ctx.familyId,
      userId: ctx.user.id,
    });
    const vorher = await prisma.recipe.count({ where: { familyId: ctx.familyId } });

    const res = await POST(kaputt("POST", "/api/agent/recipes"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["error"]);
    expect(typeof body.error).toBe("string");
    expect(await prisma.recipe.count({ where: { familyId: ctx.familyId } })).toBe(vorher);
  });

  it("PUT /api/agent/recipes/[id] antwortet mit 400 und lässt das Rezept stehen", async () => {
    const id = await legeRezeptAn();

    const res = await PUT(kaputt("PUT", `/api/agent/recipes/${id}`), params(id));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["error"]);
    expect(typeof body.error).toBe("string");
    const rezept = await prisma.recipe.findUnique({ where: { id } });
    expect(rezept?.title).toBe("Gemüse-Couscous");
  });
});

describe("GET /api/agent/recipes/[id]", () => {
  it("liefert das Rezept samt Zutaten", async () => {
    const id = await legeRezeptAn();

    const res = await GET(makeRequest("GET", `/api/agent/recipes/${id}`), params(id));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.title).toBe("Gemüse-Couscous");
    expect(body.ingredients).toHaveLength(2);
  });

  it("verweigert fremde Rezepte mit 404", async () => {
    const id = await legeRezeptAn();
    vi.mocked(requireAgentAuth).mockResolvedValue({
      familyId: fremd.familyId,
      userId: fremd.user.id,
    });

    const res = await GET(makeRequest("GET", `/api/agent/recipes/${id}`), params(id));
    expect(res.status).toBe(404);
  });
});

describe("Feld leeren und unbekannte Warengruppe über die Agent-Routen", () => {
  const ALT = { description: "Alte Beschreibung", prepTime: 10, cookTime: 20 };
  const zeiten = async (id: string) => {
    const r = await prisma.recipe.findUniqueOrThrow({ where: { id } });
    return { description: r.description, prepTime: r.prepTime, cookTime: r.cookTime };
  };

  it("null leert Beschreibung und Zeiten, Weggelassenes bleibt (#403)", async () => {
    const id = await legeRezeptAn();
    await prisma.recipe.update({ where: { id }, data: ALT });

    const eins = await PUT(makeRequest("PUT", `/api/agent/recipes/${id}`, { cookTime: null }), params(id));
    expect(eins.status).toBe(200);
    expect(await zeiten(id)).toEqual({ ...ALT, cookTime: null });

    const rest = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { description: null, prepTime: null }),
      params(id),
    );
    expect(rest.status).toBe(200);
    expect(await zeiten(id)).toEqual({ description: null, prepTime: null, cookTime: null });
  });

  it("speichert eine unbekannte oder fehlende Warengruppe als Sonstiges (#406)", async () => {
    const stamm = `WG-${Math.random().toString(36).slice(2, 8)}`;
    vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
    const res = await POST(
      makeRequest("POST", "/api/agent/recipes", {
        ...BASISREZEPT,
        ingredients: [
          { name: `${stamm}-a`, category: "Obst und so", amount: 1, unit: "g" },
          { name: `${stamm}-b`, category: null, amount: 1, unit: "g" },
          { name: `${stamm}-c`, amount: 1, unit: "g" },
        ],
      }),
    );
    expect(res.status).toBe(201);
    const id = (await res.json()).id as string;
    const geaendert = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, {
        ingredients: [{ name: `${stamm}-d`, category: "Quatsch", amount: 1, unit: "g" }],
      }),
      params(id),
    );
    expect(geaendert.status).toBe(200);

    const zutaten = await prisma.ingredient.findMany({ where: { name: { startsWith: stamm } } });
    expect(zutaten.map((z) => z.category)).toEqual(Array(4).fill("Sonstiges"));
    await prisma.recipe.delete({ where: { id } });
    await prisma.ingredient.deleteMany({ where: { name: { startsWith: stamm } } });
  });

  it("überschreibt die gute Warengruppe einer vorhandenen Zutat nicht (#406)", async () => {
    const name = `WG-${Math.random().toString(36).slice(2, 8)}-vorhanden`;
    await prisma.ingredient.create({ data: { name, category: "Gewürze & Kräuter" } });
    vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
    const zutat = { name, category: "Quatsch", amount: 1, unit: "g" };

    const res = await POST(
      makeRequest("POST", "/api/agent/recipes", { ...BASISREZEPT, ingredients: [zutat] }),
    );
    expect(res.status).toBe(201);
    const id = (await res.json()).id as string;
    const geaendert = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${id}`, { ingredients: [{ ...zutat, amount: 2 }] }),
      params(id),
    );
    expect(geaendert.status).toBe(200);

    const gespeichert = await prisma.ingredient.findUniqueOrThrow({ where: { name } });
    expect(gespeichert.category).toBe("Gewürze & Kräuter");
    await prisma.recipe.delete({ where: { id } });
    await prisma.ingredient.delete({ where: { name } });
  });
});
