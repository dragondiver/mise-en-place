/**
 * Integration tests for POST/GET /api/recipes
 *
 * Tests the full pipeline: HTTP body → createRecipeSchema → Prisma transaction → DB.
 * Only auth is mocked (external boundary). Validator + DB are real.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

// Provide a Prisma client with a generous transaction timeout for the remote DB.
// The route's default is 5s — too tight across ~200ms RTT to Railway Singapore.
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({
    adapter,
    transactionOptions: { maxWait: 10000, timeout: 30000 },
  });
  return { prisma };
});

// Auth is the only thing we mock — we test business logic, not next-auth
vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
  badRequest: (msg: string) =>
    new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    }),
}));

import { GET, POST } from "@/app/api/recipes/route";
import { requireFamily } from "@/lib/auth-helpers";
import { RECIPE_LIMITS } from "@/lib/validators";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

type RecipeResponseIngredient = { ingredient: { name: string }; amount: string; unit: string };
type RecipeResponse = { familyId: string; title: string; source: string };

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

// ---------------------------------------------------------------------------
// POST /api/recipes
// ---------------------------------------------------------------------------

describe("POST /api/recipes", () => {
  it("creates a recipe and returns 201 with the new record", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Spaghetti Carbonara",
      servings: 4,
      prepTime: 10,
      cookTime: 15,
      instructions: ["Nudeln kochen", "Sauce machen", "Alles mischen"],
      ingredients: [
        { name: "Spaghetti", amount: 400, unit: "g", category: "Nudeln" },
        { name: "Eier", amount: 4, unit: "stueck", category: "Eier" },
      ],
      tags: ["Pasta", "Klassiker"],
      source: "manual",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBeTruthy();
    expect(body.title).toBe("Spaghetti Carbonara");
    expect(body.familyId).toBe(ctx.familyId);
    expect(body.ingredients).toHaveLength(2);
    expect(body.tags).toHaveLength(2);

    // Verify it was actually written to the DB
    const inDb = await prisma.recipe.findUnique({ where: { id: body.id } });
    expect(inDb).not.toBeNull();
    expect(inDb!.title).toBe("Spaghetti Carbonara");
  });

  it("übernimmt kein vom Client gesendetes proteinreich (abgeleiteter Tag, #208)", async () => {
    const res = await POST(
      makeRequest("POST", "/api/recipes", {
        title: "Tag-Test proteinreich",
        servings: 4,
        instructions: ["Schritt 1"],
        ingredients: [{ name: "Zutat", amount: 1, unit: "stueck", category: "Sonstiges" }],
        tags: ["proteinreich", "schnell"],
        source: "manual",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.tags.map((t: { tag: { name: string } }) => t.tag.name)).toEqual(["schnell"]);
  });

  it("creates a recipe with source=imported and persists to DB", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Imported Recipe",
      servings: 4,
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Zutat", amount: 1, unit: "stueck", category: "Sonstiges" }],
      source: "imported",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.source).toBe("imported");
    const inDb = await prisma.recipe.findUnique({ where: { id: body.id } });
    expect(inDb?.source).toBe("imported");
  });

  it("returns 400 for missing required fields", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Unvollständiges Rezept",
      // missing instructions and ingredients
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_input");
  });

  it("returns 400 when ingredients array is empty", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Kein Zutaten Rezept",
      instructions: ["Schritt 1"],
      ingredients: [],
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
  });

  it("returns 400 for unknown unit", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Galonen Rezept",
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "gallon" }],
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
  });

  it("returns 400 for a description over the limit (#92) and stores nothing", async () => {
    const vorher = await prisma.recipe.count({ where: { familyId: ctx.familyId } });
    const req = makeRequest("POST", "/api/recipes", {
      title: "Zu lange Beschreibung",
      description: "a".repeat(RECIPE_LIMITS.descriptionMax + 1),
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; fieldErrors: Record<string, unknown> };
    expect(body.error).toBe("invalid_input");
    expect(body.fieldErrors).toHaveProperty("description");
    expect(await prisma.recipe.count({ where: { familyId: ctx.familyId } })).toBe(vorher);
  });

  it("accepts a description exactly at the limit (#92)", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Beschreibung an der Grenze",
      description: "a".repeat(RECIPE_LIMITS.descriptionMax),
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
  });

  it("returns 400 for a step over the limit (#92)", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Zu langer Schritt",
      instructions: ["a".repeat(RECIPE_LIMITS.instructionMaxLength + 1)],
      ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
  });

  // --- AI-generated recipe edge cases ---

  it("accepts amount = 0 (AI generates 'Prise Salz' as 0)", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Suppe mit Prise Salz",
      instructions: ["Alles in einen Topf"],
      ingredients: [
        { name: "Wasser", amount: 500, unit: "ml" },
        { name: "Meersalz", amount: 0, unit: "prise" },
      ],
      source: "ai_generated",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    const salzIngredient = body.ingredients.find(
      (i: RecipeResponseIngredient) => i.ingredient.name === "Meersalz"
    );
    expect(salzIngredient).toBeDefined();
    expect(Number(salzIngredient.amount)).toBe(0);
  });

  it("rounds float servings to int (AI sends 3.7 Portionen)", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Gerundetes Rezept",
      servings: 3.7,
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Mehl", amount: 200, unit: "g" }],
      source: "ai_generated",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.servings).toBe(4); // Math.round(3.7)
  });

  it("rounds float prepTime and cookTime (AI sends decimals)", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Gerundete Zeiten",
      prepTime: 1.5,
      cookTime: 30.7,
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Zucker", amount: 100, unit: "g" }],
      source: "ai_generated",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.prepTime).toBe(2);
    expect(body.cookTime).toBe(31);
  });

  it("normalizes unit aliases from AI (tbsp → el, tsp → tl, stück → stueck)", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "Alias-Einheiten Rezept",
      instructions: ["Alles mischen"],
      ingredients: [
        { name: "Olivenöl extra", amount: 2, unit: "tbsp" },
        { name: "Vanilleextrakt", amount: 1, unit: "tsp" },
        { name: "Limette", amount: 1, unit: "stück" },
      ],
      source: "ai_generated",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    const byName = (n: string) =>
      body.ingredients.find((i: RecipeResponseIngredient) => i.ingredient.name === n);

    expect(byName("Olivenöl extra").unit).toBe("el");
    expect(byName("Vanilleextrakt").unit).toBe("tl");
    expect(byName("Limette").unit).toBe("stueck");
  });

  it("saves a complete AI-generated payload end to end", async () => {
    const req = makeRequest("POST", "/api/recipes", {
      title: "KI Spaghetti Bolognese",
      description: "Ein klassisches Pastagericht",
      servings: 4,
      prepTime: 15.0,
      cookTime: 45.5,
      source: "ai_generated",
      instructions: [
        "Zwiebeln anbraten",
        "Hack hinzufügen",
        "Sauce köcheln lassen",
      ],
      tags: ["Pasta", "KI-Rezept"],
      ingredients: [
        { name: "Spaghetti KI", amount: 400, unit: "g", category: "Nudeln" },
        { name: "Rinderhack", amount: 500, unit: "g", category: "Fleisch" },
        { name: "Meersalz 2", amount: 0, unit: "prise", category: "Gewürze" },
        { name: "Olivenöl KI", amount: 2, unit: "el", category: "Öl" },
      ],
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.source).toBe("ai_generated");
    expect(body.cookTime).toBe(46); // Math.round(45.5)
    expect(body.prepTime).toBe(15);
    expect(body.ingredients).toHaveLength(4);
    expect(body.tags).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Auth guard
// ---------------------------------------------------------------------------

describe("auth guard", () => {
  it("returns 401 when not authenticated", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);

    const req = makeRequest("GET", "/api/recipes");
    const res = await GET(req);

    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// GET /api/recipes
// ---------------------------------------------------------------------------

describe("GET /api/recipes", () => {
  it("returns only recipes belonging to the test family", async () => {
    const res = await GET(makeRequest("GET", "/api/recipes"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    // Every returned recipe must belong to our test family
    for (const recipe of body) {
      expect(recipe.familyId).toBe(ctx.familyId);
    }
  });

  it("filters by search term", async () => {
    // Create a recipe with a distinct title
    await POST(
      makeRequest("POST", "/api/recipes", {
        title: "Einzigartiger Gurkenquark",
        instructions: ["Gurken raspeln", "Mit Quark mischen"],
        ingredients: [{ name: "Gurke", amount: 1, unit: "stueck" }],
      })
    );

    const res = await GET(
      makeRequest("GET", "/api/recipes", undefined, { search: "Gurkenquark" })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.length).toBeGreaterThanOrEqual(1);
    expect(body.every((r: RecipeResponse) => r.title.includes("Gurkenquark"))).toBe(true);
  });

  it("filters by source=ai_generated", async () => {
    const res = await GET(
      makeRequest("GET", "/api/recipes", undefined, { source: "ai_generated" })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.every((r: RecipeResponse) => r.source === "ai_generated")).toBe(true);
  });
});

describe("DELETE /api/recipes/[id]: Fehlercode", () => {
  it("unbekanntes Rezept -> 404 not_found", async () => {
    const { DELETE } = await import("@/app/api/recipes/[id]/route");
    const id = "00000000-0000-0000-0000-000000000000";
    const res = await DELETE(makeRequest("DELETE", `/api/recipes/${id}`), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("not_found");
  });
});
