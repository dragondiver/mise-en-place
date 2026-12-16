/**
 * Integration test für die Routen des Küchen-Displays (/api/kd/today und
 * /api/kd/recipes) gegen eine echte Datenbank. Nur Auth ist gemockt.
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

import { GET as TODAY } from "@/app/api/kd/today/route";
import { GET as LIST } from "@/app/api/kd/recipes/route";
import { requireFamily } from "@/lib/auth-helpers";
import { kdNewest, kdToday } from "@/lib/kd-data";
import { berlinDateString } from "@/lib/kd-today";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let other: TestContext;
let partner: { id: string };
let stranger: { id: string };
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
  partner = await prisma.user.create({
    data: { email: `partner-${ctx.familyId}@test.example`, name: "Partner", passwordHash: "x", familyId: ctx.familyId },
  });
  stranger = await prisma.user.create({
    data: { email: `stranger-${ctx.familyId}@test.example`, name: "Fremd", passwordHash: "x", familyId: other.familyId },
  });

  ids.linsen = await recipe(ctx, "Linsencurry", { prepTime: 10, cookTime: 30, imageUrl: "https://example.test/linsen.jpg" });
  ids.pasta = await recipe(ctx, "Pasta Pomodoro");
  ids.eigen = await recipe(ctx, "Eigener Favorit");
  ids.suppe = await recipe(ctx, "Gemüsesuppe");
  ids.komp = await recipe(ctx, "Ofengericht", {
    components: [{ name: "Ofen", ingredients: [{ name: "Hokkaido-Kürbis", amount: 1, unit: "stueck" }], instructions: ["x"] }],
  });
  ids.fremd = await recipe(other, "Fremdes Linsencurry");
  ids.lachs = await recipe(ctx, "Brokkoli-Ofengericht");
  ids.lachsNudeln = await recipe(ctx, "Zitronen-Nudeln mit Lachs");
  ids.nurNudeln = await recipe(ctx, "Aglio e Olio Nudeln");
  ids.nurFisch = await recipe(ctx, "Fischsuppe");
  ids.kuerbisSahne = await recipe(ctx, "Kürbissuppe mit Sahne-X");
  ids.kuerbisPur = await recipe(ctx, "Kürbispfanne-X");
  ids.kuerbisReis = await recipe(ctx, "Kürbis-Reispfanne-X", {
    components: [{ name: "Reis", ingredients: [{ name: "Reis", amount: 1, unit: "stueck" }, { name: "Fleischbrühe", amount: 1, unit: "stueck" }], instructions: ["x"] }],
  });
  ids.kuerbisEier = await recipe(ctx, "Kürbis-Omelett-X", {
    components: [{ name: "Teig", ingredients: [{ name: "Eier", amount: 3, unit: "stueck" }], instructions: ["x"] }],
  });
  ids.kartoffelbrei = await recipe(ctx, "Kürbis-Kartoffelbrei-X");
  ids.eiersalat = await recipe(ctx, "Kürbis-Tomaten-Eiersalat-X");
  ids.schlagsahne = await recipe(ctx, "Beerencreme-X", {
    components: [{ name: "Creme", ingredients: [{ name: "Schlagsahne", amount: 1, unit: "stueck" }], instructions: ["x"] }],
  });
  ids.sahneKomp = await recipe(ctx, "Auflauf-X", {
    components: [{ name: "Guss", ingredients: [{ name: "Sahne", amount: 1, unit: "stueck" }], instructions: ["x"] }],
  });

  const kuerbis = await prisma.ingredient.upsert({ where: { name: "Kürbis-KD-Test" }, update: {}, create: { name: "Kürbis-KD-Test" } });
  await prisma.recipeIngredient.create({ data: { recipeId: ids.suppe, ingredientId: kuerbis.id, amount: 1, unit: "stueck" } });
  const lachsfilet = await prisma.ingredient.upsert({ where: { name: "Lachsfilet-KD-Test" }, update: {}, create: { name: "Lachsfilet-KD-Test" } });
  await prisma.recipeIngredient.create({ data: { recipeId: ids.lachs, ingredientId: lachsfilet.id, amount: 1, unit: "stueck" } });

  // Favoriten: Partner markiert Linsencurry, der Benutzer der Familie Pasta; ein Fremder markiert Fremdes
  // und, über die Familiengrenze hinweg, auch Eigener Favorit (darf nicht zählen).
  await prisma.userFavorite.createMany({
    data: [
      { userId: partner.id, recipeId: ids.linsen },
      { userId: ctx.user.id, recipeId: ids.pasta },
      { userId: stranger.id, recipeId: ids.fremd },
      { userId: stranger.id, recipeId: ids.eigen },
    ],
  });
});

afterAll(async () => {
  await prisma.userFavorite.deleteMany({ where: { userId: { in: [partner.id, stranger.id] } } });
  await prisma.recipeIngredient.deleteMany({ where: { recipeId: { in: [ids.suppe, ids.lachs] } } });
  await prisma.ingredient.deleteMany({ where: { name: { in: ["Kürbis-KD-Test", "Lachsfilet-KD-Test"] } } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, other.familyId);
  await prisma.$disconnect();
});

beforeEach(() => {
  vi.mocked(requireFamily).mockResolvedValue(ctx.user as never);
});

async function list(q?: string, liste?: string) {
  const params: Record<string, string> = {};
  if (q) params.q = q;
  if (liste) params.liste = liste;
  const res = await LIST(makeRequest("GET", "/api/kd/recipes", undefined, Object.keys(params).length ? params : undefined));
  expect(res.status).toBe(200);
  return (await res.json()) as { mode: string; recipes: Array<{ id: string; title: string; minutes: number | null; imageUrl: string | null }> };
}

describe("GET /api/kd/recipes ohne q: Favoriten der Familie", () => {
  it("enthält die Favoriten eines anderen Mitglieds und die eigenen, nicht die einer fremden Familie", async () => {
    const body = await list();
    expect(body.mode).toBe("favorites");
    expect(body.recipes.map((r) => r.title)).toEqual(["Linsencurry", "Pasta Pomodoro"]);
  });

  it("liefert Zeit und Bild", async () => {
    const linsen = (await list()).recipes.find((r) => r.id === ids.linsen)!;
    expect(linsen.minutes).toBe(40);
    expect(linsen.imageUrl).toBe("https://example.test/linsen.jpg");
    expect((await list()).recipes.find((r) => r.id === ids.pasta)!.minutes).toBeNull();
  });

  it("schneidet die Favoriten nicht ab", async () => {
    const many = await Promise.all(Array.from({ length: 105 }, (_, i) => recipe(ctx, `Massenfavorit ${i}`)));
    await prisma.userFavorite.createMany({ data: many.map((recipeId) => ({ userId: partner.id, recipeId })) });
    expect((await list()).recipes).toHaveLength(107);
    await prisma.userFavorite.deleteMany({ where: { recipeId: { in: many } } });
  });

  it("verlangt Anmeldung", async () => {
    vi.mocked(requireFamily).mockResolvedValue(null);
    expect((await LIST(makeRequest("GET", "/api/kd/recipes"))).status).toBe(401);
    expect((await TODAY()).status).toBe(401);
  });
});

describe("GET /api/kd/recipes?q=", () => {
  it("trifft Titel, auch ohne Groß/Klein, und keine fremde Familie", async () => {
    const body = await list("linsen");
    expect(body.mode).toBe("search");
    expect(body.recipes.map((r) => r.id)).toEqual([ids.linsen]);
  });

  it("trifft Zutaten (RecipeIngredient) und Zutaten der Komponenten", async () => {
    const ids_ = (await list("kürbis")).recipes.map((r) => r.id);
    expect(ids_).toContain(ids.suppe);
    expect(ids_).toContain(ids.komp);
    expect(ids_).not.toContain(ids.pasta);
  });

  it("sucht in allen Rezepten, nicht nur in Favoriten", async () => {
    expect((await list("Gemüsesuppe")).recipes.map((r) => r.id)).toEqual([ids.suppe]);
  });

  it("nimmt Tippfehler mit (fuzzyRecipeIds)", async () => {
    expect((await list("Linsencury")).recipes.map((r) => r.id)).toContain(ids.linsen);
  });

  it("ohne Treffer: leere Liste", async () => {
    expect((await list("xyzxyz")).recipes).toEqual([]);
  });
});

describe("GET /api/kd/recipes?q= mit ganzen Sätzen (#281)", () => {
  it("\"Irgendwas mit Fisch\" findet das Rezept mit Lachsfilet über das Synonym", async () => {
    const found = (await list("Irgendwas mit Fisch")).recipes.map((r) => r.id);
    expect(found).toContain(ids.lachs);
    expect(found).toContain(ids.nurFisch);
    expect(found).not.toContain(ids.pasta);
  });

  it("zwei Wörter: das Rezept mit beiden steht vor denen mit einem", async () => {
    const found = (await list("Fisch Nudeln")).recipes.map((r) => r.id);
    expect(found[0]).toBe(ids.lachsNudeln);
    expect(found).toEqual(expect.arrayContaining([ids.lachs, ids.nurFisch, ids.nurNudeln]));
  });

  it("nur Füllwörter: leere Liste ohne Fehler", async () => {
    expect((await list("irgendwas mit")).recipes).toEqual([]);
  });

  it("ein Wort mit Füllwörtern verhält sich wie das Wort allein", async () => {
    const ohne = (await list("Gemüsesuppe")).recipes.map((r) => r.id);
    expect((await list("Ich möchte bitte eine Gemüsesuppe")).recipes.map((r) => r.id)).toEqual(ohne);
  });
});

describe("GET /api/kd/recipes?q= mit ohne (#343)", () => {
  it("\"Kürbis ohne Sahne\" findet das Rezept ohne Sahne, nicht das mit Sahne", async () => {
    const found = (await list("Kürbis ohne Sahne")).recipes.map((r) => r.id);
    expect(found).toContain(ids.kuerbisPur);
    expect(found).not.toContain(ids.kuerbisSahne);
  });

  it("\"ohne Sahne\" allein liefert alle Rezepte ohne Sahne, alphabetisch", async () => {
    const recipes = (await list("ohne Sahne")).recipes;
    const found = recipes.map((r) => r.id);
    expect(found).toEqual(expect.arrayContaining([ids.kuerbisPur, ids.pasta, ids.linsen]));
    expect(found).not.toContain(ids.kuerbisSahne);
    expect(found).not.toContain(ids.sahneKomp);
    expect(found).not.toContain(ids.fremd);
    const titles = recipes.map((r) => r.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, "de")));
  });

  it("schließt über Komponenten-Zutaten und mehrere Wörter aus", async () => {
    const found = (await list("ohne Sahne und Kürbis")).recipes.map((r) => r.id);
    expect(found).not.toContain(ids.sahneKomp);
    expect(found).not.toContain(ids.suppe);
    expect(found).toContain(ids.pasta);
  });

  it("schließt über Synonyme aus: ohne Fisch ohne Lachs-Rezept", async () => {
    const found = (await list("Nudeln ohne Fisch")).recipes.map((r) => r.id);
    expect(found).toContain(ids.nurNudeln);
    expect(found).not.toContain(ids.lachsNudeln);
  });

  it("\"Kürbis ohne Ei\" behält Reis und Fleisch, entfernt Eier", async () => {
    const found = (await list("Kürbis ohne Ei")).recipes.map((r) => r.id);
    expect(found).toContain(ids.kuerbisReis);
    expect(found).not.toContain(ids.kuerbisEier);
  });

  it("\"ohne Ei\" lässt Kartoffelbrei stehen, \"ohne Eier\" entfernt Tomaten-Eiersalat", async () => {
    expect((await list("Kürbis ohne Ei")).recipes.map((r) => r.id)).toContain(ids.kartoffelbrei);
    const found = (await list("Kürbis ohne Eier")).recipes.map((r) => r.id);
    expect(found).not.toContain(ids.eiersalat);
    expect(found).toContain(ids.kartoffelbrei);
  });

  it("\"ohne Sahne\" entfernt auch Schlagsahne", async () => {
    const found = (await list("ohne Sahne")).recipes.map((r) => r.id);
    expect(found).not.toContain(ids.schlagsahne);
    expect(found).toContain(ids.kuerbisReis);
  });

  it("\"ohne\" allein: leere Liste", async () => {
    expect((await list("ohne")).recipes).toEqual([]);
  });
});

describe("heute geplant", () => {
  it("liefert den Plan von heute in Tagesreihenfolge mit den Portionen des Plans", async () => {
    const today = berlinDateString(new Date());
    await prisma.mealPlan.createMany({
      data: [
        { date: new Date(today), mealType: "dinner", servings: 2, recipeId: ids.pasta, userId: ctx.user.id, familyId: ctx.familyId },
        { date: new Date(today), mealType: "lunch", servings: 3, recipeId: ids.linsen, userId: ctx.user.id, familyId: ctx.familyId },
        { date: new Date("2001-01-01"), mealType: "dinner", servings: 9, recipeId: ids.suppe, userId: ctx.user.id, familyId: ctx.familyId },
      ],
    });
    const res = await TODAY();
    const body = (await res.json()) as { date: string; entries: Array<{ mealType: string; servings: number; recipe: { id: string } }> };
    expect(body.date).toBe(today);
    expect(body.entries.map((e) => [e.mealType, e.servings, e.recipe.id])).toEqual([
      ["lunch", 3, ids.linsen],
      ["dinner", 2, ids.pasta],
    ]);
  });

  it("nimmt den Berliner Tag, wenn es in UTC noch gestern ist", async () => {
    await prisma.mealPlan.create({
      data: { date: new Date("2031-03-05"), mealType: "dinner", servings: 5, recipeId: ids.suppe, userId: ctx.user.id, familyId: ctx.familyId },
    });
    expect((await kdToday(ctx.familyId, new Date("2031-03-04T23:30:00Z"))).entries.map((e) => e.servings)).toEqual([5]);
    expect((await kdToday(ctx.familyId, new Date("2031-03-04T22:30:00Z"))).entries).toEqual([]);
  });

  it("zeigt nichts aus dem Plan einer fremden Familie", async () => {
    const today = berlinDateString(new Date());
    await prisma.mealPlan.create({
      data: { date: new Date(today), mealType: "breakfast", servings: 1, recipeId: ids.fremd, userId: stranger.id, familyId: other.familyId },
    });
    const body = (await (await TODAY()).json()) as { entries: Array<{ mealType: string }> };
    expect(body.entries.map((e) => e.mealType)).not.toContain("breakfast");
  });
});

describe("Neueste (#341)", () => {
  const made: string[] = [];
  beforeAll(async () => {
    // Zeitstempel weit in der Zukunft, damit die Reihenfolge von den übrigen Testrezepten unabhängig ist.
    for (const [i, title] of ["Neu A", "Neu B", "Neu C"].entries()) {
      made.push(await recipe(ctx, title, { createdAt: new Date(Date.UTC(2100, 0, 1 + i)) }));
    }
    made.push(await recipe(other, "Fremd neu", { createdAt: new Date(Date.UTC(2100, 5, 1)) }));
  });

  it("liefert die Rezepte der Familie, das zuletzt angelegte zuerst, ohne fremde Familie", async () => {
    const body = await list(undefined, "neueste");
    expect(body.mode).toBe("newest");
    expect(body.recipes.slice(0, 3).map((r) => r.title)).toEqual(["Neu C", "Neu B", "Neu A"]);
    expect(body.recipes.map((r) => r.title)).not.toContain("Fremd neu");
  });

  it("begrenzt auf 20, kdNewest nimmt ein eigenes Limit", async () => {
    expect((await list(undefined, "neueste")).recipes.length).toBeLessThanOrEqual(20);
    expect((await kdNewest(ctx.familyId, 2)).map((r) => r.title)).toEqual(["Neu C", "Neu B"]);
  });

  it("q hat Vorrang vor liste", async () => {
    const body = await list("Pasta", "neueste");
    expect(body.mode).toBe("search");
    expect(body.recipes.map((r) => r.title)).toContain("Pasta Pomodoro");
  });

  it("unbekannter Wert für liste: Favoriten wie bisher", async () => {
    expect((await list(undefined, "xyz")).mode).toBe("favorites");
  });

  it("verlangt Anmeldung", async () => {
    vi.mocked(requireFamily).mockResolvedValue(null);
    expect((await LIST(makeRequest("GET", "/api/kd/recipes", undefined, { liste: "neueste" }))).status).toBe(401);
  });
});
