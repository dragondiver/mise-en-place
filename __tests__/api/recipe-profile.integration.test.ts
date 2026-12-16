/**
 * Küche, Diät und Saison (#157): Das Profil entsteht im Hintergrund beim
 * Anlegen und wenn sich Zutaten oder Titel ändern; die Kochbuch-API liefert
 * die Filter-Werte. Das Modell ist durch einen Fake ersetzt.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

const offeneHintergrundarbeit = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      offeneHintergrundarbeit.push(Promise.resolve(fn()));
    },
  };
});

vi.mock("@/lib/ai", () => ({
  estimateNutrition: vi.fn().mockResolvedValue(null),
  classifyComponentsWithAI: vi.fn().mockResolvedValue(null),
  identifyMainIngredients: vi.fn(),
  profileRecipe: vi.fn(),
  assignStepIngredients: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (m: string) => new Response(JSON.stringify({ error: m }), { status: 400 }),
}));

import { identifyMainIngredients, profileRecipe } from "@/lib/ai";
import { requireFamily } from "@/lib/auth-helpers";
import { createRecipe, updateRecipe } from "@/lib/recipes";
import { getKochbuch } from "@/lib/kochbuch";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });

const REZEPT = {
  title: "Profil-Testrezept",
  servings: 2,
  instructions: ["Schneiden", "Braten"],
  tags: [],
  ingredients: [
    { name: "Profilspargel", category: "Gemüse", amount: 500, unit: "g" as const },
    { name: "Profilbutter", category: "Milchprodukte", amount: 20, unit: "g" as const },
  ],
  source: "manual" as const,
  language: "de" as const,
};

async function hintergrundAbwarten() {
  while (offeneHintergrundarbeit.length > 0) await Promise.all(offeneHintergrundarbeit.splice(0));
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
});

beforeEach(() => {
  vi.mocked(identifyMainIngredients).mockReset().mockResolvedValue(["Spargel"]);
  vi.mocked(profileRecipe)
    .mockReset()
    .mockResolvedValue({ cuisine: "deutsch", diet: "vegetarisch", seasonMonths: [4, 5, 6] });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("Migration: Vorgabewerte", () => {
  it("ein Rezept ohne Profil hat Küche und Diät null und keine Saison", async () => {
    const r = await prisma.recipe.create({
      data: { title: "Ohne Profil", instructions: [], familyId: ctx.familyId, createdById: ctx.user.id },
    });
    expect(r.cuisine).toBeNull();
    expect(r.diet).toBeNull();
    expect(r.seasonMonths).toEqual([]);
  });
});

describe("Profil beim Anlegen", () => {
  it("gibt dem Modell die Tags des Rezepts mit", async () => {
    await createRecipe({ ...REZEPT, title: "Profil-Tagrezept", tags: ["profiltagvegetarisch"] }, actor());
    await hintergrundAbwarten();
    expect(profileRecipe).toHaveBeenCalledWith("Profil-Tagrezept", expect.any(Array), ["Spargel"], ["profiltagvegetarisch"]);
  });

  it("schreibt Küche, Diät und Saison und gibt dem Modell die frischen Hauptzutaten mit", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();

    const r = await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } });
    expect(r).toMatchObject({ cuisine: "deutsch", diet: "vegetarisch", seasonMonths: [4, 5, 6], mainIngredients: ["Spargel"] });
    expect(profileRecipe).toHaveBeenCalledWith("Profil-Testrezept", ["Profilspargel", "Profilbutter"], ["Spargel"], expect.any(Array));
  });

  it("ein Fehlschlag des Modells lässt das Rezept ohne Urteil stehen", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(profileRecipe).mockResolvedValue(null);
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    const r = await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } });
    expect(r).toMatchObject({ cuisine: null, diet: null, seasonMonths: [], mainIngredients: ["Spargel"] });
  });

  it("ein Wurf des Modells bricht das Anlegen nicht ab", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(profileRecipe).mockRejectedValue(new Error("boom"));
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    expect(await prisma.recipe.findUnique({ where: { id: neu.id } })).not.toBeNull();
  });
});

describe("Profil beim Ändern", () => {
  it("neue Zutaten: Hauptzutaten und Profil werden neu beurteilt", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    vi.mocked(identifyMainIngredients).mockResolvedValue(["Linsen"]);
    vi.mocked(profileRecipe).mockResolvedValue({ cuisine: "indisch", diet: "vegan", seasonMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });

    await updateRecipe(neu.id, { ingredients: [{ name: "Profillinsen", category: "Trockenware", amount: 200, unit: "g" }] }, ["ingredients"], actor());
    await hintergrundAbwarten();

    const r = await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } });
    expect(r).toMatchObject({ cuisine: "indisch", diet: "vegan", mainIngredients: ["Linsen"] });
    expect(r.seasonMonths).toHaveLength(12);
    expect(profileRecipe).toHaveBeenLastCalledWith("Profil-Testrezept", ["Profillinsen"], ["Linsen"], expect.any(Array));
  });

  it("nur der Titel: das Profil wird neu beurteilt, die Hauptzutaten bleiben stehen", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    vi.mocked(identifyMainIngredients).mockClear();
    vi.mocked(profileRecipe).mockClear().mockResolvedValue({ cuisine: "griechisch", diet: "vegetarisch", seasonMonths: [4, 5] });

    await updateRecipe(neu.id, { title: "Griechischer Spargel" }, ["title"], actor());
    await hintergrundAbwarten();

    expect(identifyMainIngredients).not.toHaveBeenCalled();
    const r = await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } });
    expect(r).toMatchObject({ cuisine: "griechisch", seasonMonths: [4, 5], mainIngredients: ["Spargel"] });
    expect(profileRecipe).toHaveBeenCalledWith("Griechischer Spargel", ["Profilspargel", "Profilbutter"], ["Spargel"], expect.any(Array));
  });

  it("ein gesendeter, aber gleicher Titel kostet keinen Modellaufruf", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    vi.mocked(profileRecipe).mockClear();
    await updateRecipe(neu.id, { title: REZEPT.title }, ["title"], actor());
    await hintergrundAbwarten();
    expect(profileRecipe).not.toHaveBeenCalled();
  });

  it("Änderungen ohne Zutaten und Titel kosten keinen Modellaufruf", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    vi.mocked(profileRecipe).mockClear();
    await updateRecipe(neu.id, { rating: 5 }, ["rating"], actor());
    await hintergrundAbwarten();
    expect(profileRecipe).not.toHaveBeenCalled();
  });

  it("ein verworfenes Feld überschreibt kein altes Urteil", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    vi.mocked(profileRecipe).mockResolvedValue({ cuisine: null, diet: "vegan", seasonMonths: [] });
    await updateRecipe(neu.id, { title: "Spargel pur" }, ["title"], actor());
    await hintergrundAbwarten();
    const r = await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } });
    expect(r).toMatchObject({ cuisine: "deutsch", diet: "vegan", seasonMonths: [4, 5, 6] });
  });
});

describe("Küche von Hand (#157)", () => {
  it("eine von Hand gesetzte Küche bleibt bei neuen Zutaten und neuem Titel; Diät und Saison werden neu beurteilt", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    await updateRecipe(neu.id, { cuisine: "griechisch" }, ["cuisine"], actor());
    await hintergrundAbwarten();
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({ cuisine: "griechisch", cuisineManual: true });

    vi.mocked(profileRecipe).mockClear().mockResolvedValue({ cuisine: "indisch", diet: "vegan", seasonMonths: [1, 2] });
    await updateRecipe(neu.id, { title: "Neuer Titel Handküche" }, ["title"], actor());
    await hintergrundAbwarten();
    await updateRecipe(neu.id, { ingredients: [{ name: "Profillinsen", category: "Trockenware", amount: 200, unit: "g" }] }, ["ingredients"], actor());
    await hintergrundAbwarten();

    expect(profileRecipe).toHaveBeenCalled();
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({
      cuisine: "griechisch",
      cuisineManual: true,
      diet: "vegan",
      seasonMonths: [1, 2],
    });
  });

  it("\"keine\" von Hand (null) bleibt null, die KI füllt sie nicht wieder", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    await updateRecipe(neu.id, { cuisine: null }, ["cuisine"], actor());
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({ cuisine: null, cuisineManual: true });

    await updateRecipe(neu.id, { title: "Titel nach keine" }, ["title"], actor());
    await hintergrundAbwarten();
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({ cuisine: null, cuisineManual: true });
  });

  it("ohne Handwahl beurteilt die KI die Küche weiter neu (cuisineManual false)", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    const r = await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } });
    expect(r).toMatchObject({ cuisine: "deutsch", cuisineManual: false });
  });

  it("eine Änderung ohne Küche im Körper lässt Küche und Flag unberührt", async () => {
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    await updateRecipe(neu.id, { rating: 4 }, ["rating"], actor());
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({ cuisine: "deutsch", cuisineManual: false });
  });
});

describe("PUT /api/recipes/[id] und Agent-PUT (#157)", () => {
  it("die Weboberfläche setzt die Küche und das Flag; unbekannte Küche gibt 400", async () => {
    const { PUT } = await import("@/app/api/recipes/[id]/route");
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    const params = { params: Promise.resolve({ id: neu.id }) };

    const bad = await PUT(makeRequest("PUT", `/api/recipes/${neu.id}`, { cuisine: "thailändisch" }), params);
    expect(bad.status).toBe(400);

    const ok = await PUT(makeRequest("PUT", `/api/recipes/${neu.id}`, { cuisine: "italienisch" }), params);
    expect(ok.status).toBe(200);
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({ cuisine: "italienisch", cuisineManual: true });
  });

  it("der Agent-PUT ignoriert eine mitgeschickte Küche", async () => {
    const { PUT } = await import("@/app/api/agent/recipes/[id]/route");
    const { requireAgentAuth } = await import("@/lib/agent-auth");
    vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
    const neu = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();

    const res = await PUT(
      makeRequest("PUT", `/api/agent/recipes/${neu.id}`, { servings: 3, cuisine: "mexikanisch" }),
      { params: Promise.resolve({ id: neu.id }) }
    );
    expect(res.status).toBe(200);
    expect(await prisma.recipe.findUniqueOrThrow({ where: { id: neu.id } })).toMatchObject({ servings: 3, cuisine: "deutsch", cuisineManual: false });
  });
});

describe("Kochbuch-Filter aus dem Profil", () => {
  it("vegetarisch, vegan, Saison und Küche; ohne Urteil unbekannt", async () => {
    const mk = (title: string, extra: Record<string, unknown>) =>
      prisma.recipe.create({ data: { title, instructions: [], familyId: ctx.familyId, createdById: ctx.user.id, ...extra } });
    await mk("KB Gulasch", { cuisine: "deutsch", diet: "fleisch", seasonMonths: [10, 11] });
    await mk("KB Spargelsuppe", { cuisine: "deutsch", diet: "vegetarisch", seasonMonths: [4, 5, 6] });
    await mk("KB Dal", { cuisine: "indisch", diet: "vegan", seasonMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });

    const mai = new Date("2026-05-10T10:00:00Z");
    const { recipes } = await getKochbuch(ctx.familyId, mai);
    const by = Object.fromEntries(recipes.map((r) => [r.title, r]));
    expect(by["KB Gulasch"]).toMatchObject({ cuisine: "deutsch", vegetarian: false, vegan: false, inSeason: false });
    expect(by["KB Spargelsuppe"]).toMatchObject({ vegetarian: true, vegan: false, inSeason: true });
    expect(by["KB Dal"]).toMatchObject({ cuisine: "indisch", vegetarian: true, vegan: true, inSeason: true });
    expect(by["Ohne Profil"]).toMatchObject({ cuisine: null, vegetarian: null, vegan: null, inSeason: null });

    const november = await getKochbuch(ctx.familyId, new Date("2026-11-10T10:00:00Z"));
    expect(november.recipes.find((r) => r.title === "KB Gulasch")?.inSeason).toBe(true);
    expect(november.recipes.find((r) => r.title === "KB Spargelsuppe")?.inSeason).toBe(false);
  });
});
