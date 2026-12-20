/**
 * Integration tests: gespeicherte Zuordnung Rohname -> Einkaufsname (#370)
 *
 * Gemockt sind nur Auth und das Modell (es ordnet Rohnamen zu). Alles andere
 * läuft gegen die echte Datenbank: Speichern der Zuordnung, Bauen der Liste,
 * Aktualisieren, Hinzufügen per App und Agent, Einstellungen.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));
vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));
vi.mock("@/lib/ai", () => ({
  assignShoppingNames: vi.fn(),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/ai-budget", () => ({ allowAiEnrichment: vi.fn().mockResolvedValue(true) }));

import { POST as NEW_LIST, PATCH as REFRESH } from "@/app/api/shopping/route";
import { POST as APP_ADD } from "@/app/api/shopping/[id]/items/route";
import { POST as AGENT_ADD } from "@/app/api/agent/shopping/items/route";
import { GET as MAPPINGS } from "@/app/api/family/ingredient-mappings/route";
import { PATCH as MAPPING_PATCH, DELETE as MAPPING_DELETE } from "@/app/api/family/ingredient-mappings/[id]/route";
import { requireFamily } from "@/lib/auth-helpers";
import { requireAgentAuth } from "@/lib/agent-auth";
import { assignShoppingNames } from "@/lib/ai";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
let other: TestContext;
let listId: string;

// Ohne Ziffern: Handnamen mit Ziffer werden beim Aktualisieren nicht zugeordnet.
const s = Math.random().toString(36).slice(2, 8).replace(/\d/g, "x");
const RANGE = { startDate: "2026-04-06", endDate: "2026-04-12" };

// Rohname -> was das (gemockte) Modell antwortet
const OEL_RAW = `Bestes Olivenöl (für die Sauce) ${s}`;
const OEL2_RAW = `Olivenöl nativ ${s}`;
const OEL = `Olivenöl ${s}`;
const ZEHE_RAW = `Knoblauchzehen, in dünne Scheiben geschnitten ${s}`;
const KNOLLE_RAW = `kleine Knoblauchknollen, Zehen halbiert ${s}`;
const KNOLLE = `Knoblauchknolle ${s}`;
const WASSER_RAW = `kochend heißes Wasser ${s}`;
const WASSER = `Wasser ${s}`;
const SALZ_RAW = `Meersalz ${s}`;
const SALZ = `Salz ${s}`;
const BUTTER_RAW = `Butter ${s}`;
const KORI_RAW = `frisches Koriandergrün, grob gehackt ${s}`;
const KORI = `Koriandergrün, frisch ${s}`;
// Namen, die nur von Hand auf die Liste kommen (nicht aus einem Rezept)
const HAND_KORI = `Koriander ${s}`;
const HAND_KNOBLAUCH = `Knoblauch ${s}`;

const ANSWERS: Record<string, { shoppingName: string; category: string; handling?: string; part?: string }> = {
  [OEL_RAW]: { shoppingName: OEL, category: "Öle & Essig" },
  [OEL2_RAW]: { shoppingName: OEL, category: "Öle & Essig" },
  [ZEHE_RAW]: { shoppingName: KNOLLE, category: "Obst & Gemüse", part: "zehe" },
  [KNOLLE_RAW]: { shoppingName: KNOLLE, category: "Obst & Gemüse", part: "ganz" },
  [WASSER_RAW]: { shoppingName: WASSER, category: "Getränke", handling: "skip" },
  [SALZ_RAW]: { shoppingName: SALZ, category: "Gewürze & Kräuter", handling: "noAmount" },
  [BUTTER_RAW]: { shoppingName: BUTTER_RAW, category: "Milchprodukte & Eier" },
  [KORI_RAW]: { shoppingName: KORI, category: "Obst & Gemüse" },
};

// Nur beim Aktualisieren aufgelöst: Namen von Handzeilen
const HAND_ANSWERS: typeof ANSWERS = {
  [HAND_KORI]: { shoppingName: KORI, category: "Obst & Gemüse" },
  [HAND_KNOBLAUCH]: { shoppingName: KNOLLE, category: "Obst & Gemüse", part: "zehe" },
};

function mockModel() {
  vi.mocked(assignShoppingNames).mockReset().mockImplementation(async (names: string[]) =>
    names.map((n) => {
      const a = ANSWERS[n] ?? HAND_ANSWERS[n];
      return a ? ({ handling: "normal", part: null, ...a } as never) : null;
    })
  );
}

async function rows() {
  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId },
    include: { ingredient: true },
  });
  return items
    .map((i) => ({ name: i.ingredient.name, amount: Number(i.amount), unit: i.unit, manualAmount: Number(i.manualAmount) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit));
}
const rowOf = async (name: string) => (await rows()).filter((r) => r.name === name);

const agentAdd = (body: Record<string, unknown>) =>
  AGENT_ADD(makeRequest("POST", "/api/agent/shopping/items", body));
const appAdd = (body: Record<string, unknown>) =>
  APP_ADD(makeRequest("POST", `/api/shopping/${listId}/items`, body), { params: Promise.resolve({ id: listId }) });
const refresh = () => REFRESH(makeRequest("PATCH", `/api/shopping?id=${listId}`, { language: "de" }));

async function seedMeal(c: TestContext, title: string, ingredients: [string, number, string][]) {
  const recipe = await prisma.recipe.create({
    data: { title, servings: 2, instructions: ["Kochen"], familyId: c.familyId, createdById: c.user.id },
  });
  for (const [name, amount, unit] of ingredients) {
    const ing = await prisma.ingredient.upsert({ where: { name }, update: {}, create: { name } });
    await prisma.recipeIngredient.create({ data: { recipeId: recipe.id, ingredientId: ing.id, amount, unit: unit as never } });
  }
  await prisma.mealPlan.create({
    data: { familyId: c.familyId, recipeId: recipe.id, userId: c.user.id, date: new Date("2026-04-08"), mealType: "dinner", servings: 2 },
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  other = await seedTestFamily(prisma);

  await seedMeal(ctx, "Tangia", [
    [OEL_RAW, 2, "el"],
    [ZEHE_RAW, 8, "stueck"],
    [KNOLLE_RAW, 1.33, "stueck"],
    [WASSER_RAW, 500, "ml"],
    [SALZ_RAW, 0.67, "prise"],
    [BUTTER_RAW, 1, "stueck"],
  ]);
  await seedMeal(ctx, "Pasta", [
    [OEL2_RAW, 60, "ml"],
    [BUTTER_RAW, 150, "g"],
    [KORI_RAW, 1, "bund"],
  ]);
});

beforeEach(async () => {
  mockModel();
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.ingredientMapping.deleteMany({ where: { familyId: ctx.familyId } });
  const res = await NEW_LIST(makeRequest("POST", "/api/shopping", { name: "Woche", ...RANGE }));
  expect(res.status).toBe(201);
  listId = (await res.json()).id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, other.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { contains: s } } });
  await prisma.$disconnect();
});

describe("Liste aus gespeicherten Zuordnungen", () => {
  it("baut die Zeilen: Olivenöl in ml, Knoblauch in Knollen, kein Wasser, Salz ohne Menge, Butter getrennt", async () => {
    expect(await rowOf(OEL)).toEqual([{ name: OEL, amount: 90, unit: "ml", manualAmount: 0 }]);
    expect(await rowOf(KNOLLE)).toEqual([{ name: KNOLLE, amount: 3, unit: "stueck", manualAmount: 0 }]);
    expect(await rowOf(WASSER)).toEqual([]);
    expect(await rowOf(SALZ)).toEqual([{ name: SALZ, amount: 0, unit: "prise", manualAmount: 0 }]);
    expect(await rowOf(BUTTER_RAW)).toEqual([
      { name: BUTTER_RAW, amount: 150, unit: "g", manualAmount: 0 },
      { name: BUTTER_RAW, amount: 1, unit: "stueck", manualAmount: 0 },
    ]);
  });

  it("speichert die Zuordnungen je Familie als source ai", async () => {
    const stored = await prisma.ingredientMapping.findMany({ where: { familyId: ctx.familyId } });
    expect(stored.map((m) => m.rawName).sort()).toEqual(Object.keys(ANSWERS).sort());
    // Handnamen werden nur beim Aktualisieren aufgelöst, nicht beim Bauen der Liste
    expect(stored.every((m) => m.source === "ai")).toBe(true);
    expect(await prisma.ingredientMapping.count({ where: { familyId: other.familyId } })).toBe(0);
  });

  it("zweimal aktualisieren ergibt dieselbe Liste, ohne weiteren Modellaufruf", async () => {
    const first = await rows();
    vi.mocked(assignShoppingNames).mockClear();

    expect((await refresh()).status).toBe(200);
    expect((await refresh()).status).toBe(200);

    expect(await rows()).toEqual(first);
    expect(assignShoppingNames).not.toHaveBeenCalled();
  });

  it("Handmengen bleiben beim Aktualisieren erhalten, auch über EL/ml und Zehen/Knollen hinweg", async () => {
    // 60 ml Olivenöl und 1 Knolle von Hand (Telefon bzw. App)
    expect((await agentAdd({ name: OEL, amount: 60, unit: "ml" })).status).toBe(201);
    expect((await appAdd({ ingredientName: KNOLLE, amount: 1, unit: "stueck" })).status).toBe(201);
    // 2 EL Olivenöl: dieselbe Zeile wie die 150 ml, nicht eine zweite
    expect((await agentAdd({ name: OEL, amount: 2, unit: "el" })).status).toBe(201);

    const expected = [
      { name: KNOLLE, amount: 4, unit: "stueck", manualAmount: 1 },
      { name: OEL, amount: 180, unit: "ml", manualAmount: 90 },
    ];
    const pick = async () => (await rows()).filter((r) => r.name === KNOLLE || r.name === OEL);
    expect(await pick()).toEqual(expected);

    for (let i = 0; i < 2; i++) {
      expect((await refresh()).status).toBe(200);
      expect(await pick()).toEqual(expected);
    }
  });

  it("Zehen von Hand über die Zuordnung: 3 Zehen werden eine Knolle", async () => {
    expect((await agentAdd({ name: ZEHE_RAW, amount: 3, unit: "stueck" })).status).toBe(201);
    expect(await rowOf(KNOLLE)).toEqual([{ name: KNOLLE, amount: 4, unit: "stueck", manualAmount: 1 }]);
  });

  it("Salz per Telefon mit Einheit stueck fällt auf die Salz-Zeile aus dem Rezept: Menge bleibt 0 in prise", async () => {
    expect((await agentAdd({ name: SALZ_RAW, amount: 2, unit: "stueck" })).status).toBe(201);
    expect(await rowOf(SALZ)).toEqual([{ name: SALZ, amount: 0, unit: "prise", manualAmount: 0 }]);
    expect(await rowOf(SALZ_RAW)).toEqual([]);
  });

  it("ganze Knollen von Hand werden aufgerundet: 1,2 Knollen = 2", async () => {
    expect((await agentAdd({ name: KNOLLE_RAW, amount: 1.2, unit: "stueck" })).status).toBe(201);
    expect(await rowOf(KNOLLE)).toEqual([{ name: KNOLLE, amount: 5, unit: "stueck", manualAmount: 2 }]);
  });

  it("Handwasser unter dem Rohnamen wird beim Hinzufügen nicht verworfen", async () => {
    expect((await agentAdd({ name: WASSER_RAW, amount: 1, unit: "l" })).status).toBe(201);
    expect(await rowOf(WASSER)).toEqual([{ name: WASSER, amount: 1, unit: "l", manualAmount: 0 }]);
  });

  it("von Hand eingetragenes Wasser bleibt, auch nach dem Aktualisieren", async () => {
    expect((await agentAdd({ name: `2 Kisten Sprudel classic calw ${s}`, amount: 2, unit: "stueck" })).status).toBe(201);
    expect((await agentAdd({ name: WASSER, amount: 1, unit: "l" })).status).toBe(201);
    expect((await refresh()).status).toBe(200);
    expect(await rowOf(WASSER)).toEqual([{ name: WASSER, amount: 1, unit: "l", manualAmount: 0 }]);
    expect(await rowOf(`2 Kisten Sprudel classic calw ${s}`)).toHaveLength(1);
  });

  it("Aktualisieren ordnet Handeinträge zu: Koriander von Hand plus Rezept-Koriandergrün ergeben eine Zeile", async () => {
    // Beim Hinzufügen unbekannt: bleibt unter dem eigenen Namen stehen, ohne Modellaufruf
    expect((await agentAdd({ name: HAND_KORI, amount: 2, unit: "bund" })).status).toBe(201);
    expect(await rowOf(HAND_KORI)).toHaveLength(1);
    expect(await rowOf(KORI)).toHaveLength(1);

    for (let i = 0; i < 2; i++) {
      expect((await refresh()).status).toBe(200);
      expect(await rowOf(HAND_KORI)).toEqual([]);
      expect(await rowOf(KORI)).toEqual([{ name: KORI, amount: 3, unit: "bund", manualAmount: 2 }]);
    }
  });

  it("Aktualisieren hängt einen Handeintrag Knoblauch auf die Knoblauchknolle um", async () => {
    expect((await agentAdd({ name: HAND_KNOBLAUCH, amount: 3, unit: "stueck" })).status).toBe(201);

    expect((await refresh()).status).toBe(200);

    expect(await rowOf(HAND_KNOBLAUCH)).toEqual([]);
    expect(await rowOf(KNOLLE)).toEqual([{ name: KNOLLE, amount: 4, unit: "stueck", manualAmount: 1 }]);
    expect((await refresh()).status).toBe(200);
    expect(await rowOf(KNOLLE)).toEqual([{ name: KNOLLE, amount: 4, unit: "stueck", manualAmount: 1 }]);
  });

  it("Zehen-Umrechnung ist beim Aktualisieren idempotent: Zuordnung part zehe auf den Einkaufsnamen selbst, Handzeile und manualAmount schrumpfen nicht", async () => {
    // Ein Rezept schreibt den Einkaufsnamen selbst für Zehen: rawKey gleich shoppingName, part zehe.
    await prisma.ingredientMapping.create({
      data: { familyId: ctx.familyId, rawKey: KNOLLE.toLowerCase(), rawName: KNOLLE, shoppingName: KNOLLE, part: "zehe", source: "manual" },
    });
    expect((await agentAdd({ name: KNOLLE, amount: 2, unit: "stueck" })).status).toBe(201);
    // zusätzlich eine eigene Handzeile unter demselben Namen (vor dem Zusammenführen)
    const knolle = await prisma.ingredient.findUniqueOrThrow({ where: { name: KNOLLE } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: knolle.id, amount: 2, unit: "stueck", isManual: true },
    });
    const before = await rowOf(KNOLLE);

    for (let i = 0; i < 3; i++) {
      expect((await refresh()).status).toBe(200);
      const rows3 = await rowOf(KNOLLE);
      expect(rows3).toHaveLength(1);
      expect(rows3[0].amount).toBeGreaterThanOrEqual(before[0].amount);
      expect(rows3[0].manualAmount).toBeGreaterThanOrEqual(before[0].manualAmount);
      if (i > 0) expect(rows3).toEqual(await rowOf(KNOLLE));
    }
    const settled = await rowOf(KNOLLE);
    expect((await refresh()).status).toBe(200);
    expect(await rowOf(KNOLLE)).toEqual(settled);
    // 3 aus dem Rezept + 2 per Telefon (ceil(2/10) = 1 beim Hinzufügen, siehe applyMapping) + 2 Handzeile
    expect(settled[0].amount).toBe(3 + 1 + 2);
  });

  it("Handeintrag unter dem Einkaufsnamen Salz bekommt handling noAmount der bestehenden Zuordnung: 1 Prise wird ohne Menge", async () => {
    const salz = await prisma.ingredient.findUniqueOrThrow({ where: { name: SALZ } });
    const planRow = await prisma.shoppingItem.findFirstOrThrow({ where: { shoppingListId: listId, ingredientId: salz.id } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: salz.id, amount: 1, unit: "prise", isManual: true },
    });
    expect(planRow.isManual).toBe(false);

    expect((await refresh()).status).toBe(200);

    expect(await rowOf(SALZ)).toEqual([{ name: SALZ, amount: 0, unit: "prise", manualAmount: 0 }]);
  });

  it("eine Handzeile mit Ziffer im Namen wird beim Aktualisieren weder umbenannt noch ans Modell geschickt", async () => {
    const name = `2 Kisten Sprudel classic calw ${s}`; // Ziffer im Namen
    const zutat = await prisma.ingredient.upsert({ where: { name }, update: {}, create: { name } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: zutat.id, amount: 0, unit: "stueck", isManual: true },
    });
    // Das Modell würde sie zu "Sprudel classic calw" machen.
    vi.mocked(assignShoppingNames).mockReset().mockImplementation(async (names: string[]) =>
      names.map((n) => ({ shoppingName: n.replace(/^\d+ Kisten /, ""), category: null, handling: "normal", part: null } as never))
    );

    expect((await refresh()).status).toBe(200);

    expect(await rowOf(name)).toEqual([{ name, amount: 0, unit: "stueck", manualAmount: 0 }]);
    const asked = vi.mocked(assignShoppingNames).mock.calls.flatMap((c) => c[0]);
    expect(asked).not.toContain(name);
  });

  it("Aktualisieren fasst Handwasser nicht an und lässt abgehakte Handzeilen stehen", async () => {
    await agentAdd({ name: WASSER_RAW, amount: 1, unit: "l" });
    const kori = await prisma.ingredient.upsert({ where: { name: HAND_KORI }, update: {}, create: { name: HAND_KORI } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: kori.id, amount: 5, unit: "bund", isManual: true, checked: true },
    });

    expect((await refresh()).status).toBe(200);

    expect(await rowOf(WASSER)).toEqual([{ name: WASSER, amount: 1, unit: "l", manualAmount: 0 }]);
    expect(await rowOf(HAND_KORI)).toEqual([{ name: HAND_KORI, amount: 5, unit: "bund", manualAmount: 0 }]);
  });

  it("Hinzufügen ruft das Modell nie auf", async () => {
    vi.mocked(assignShoppingNames).mockClear();
    await agentAdd({ name: `Unbekannt ${s}`, amount: 1 });
    await appAdd({ ingredientName: `Noch unbekannt ${s}`, amount: 1, unit: "stueck" });
    expect(assignShoppingNames).not.toHaveBeenCalled();
  });

  it("ein Rückfall (keine Antwort für die Nummer) wird nicht gespeichert und beim nächsten Mal neu versucht", async () => {
    await prisma.ingredientMapping.deleteMany({ where: { familyId: ctx.familyId } });
    vi.mocked(assignShoppingNames).mockReset().mockImplementation(async (names: string[]) =>
      names.map((n) => (n === BUTTER_RAW ? null : ({ shoppingName: `X ${n}`, category: null, handling: "normal", part: null } as never)))
    );
    expect((await refresh()).status).toBe(200);
    const stored = await prisma.ingredientMapping.findMany({ where: { familyId: ctx.familyId } });
    expect(stored.some((m) => m.rawName === BUTTER_RAW)).toBe(false);
    expect(stored.length).toBeGreaterThan(0);

    vi.mocked(assignShoppingNames).mockClear();
    mockModel();
    await refresh();
    expect(vi.mocked(assignShoppingNames).mock.calls[0][0]).toEqual([BUTTER_RAW]);
  });
});

describe("Einstellungen: Zuordnungen der eigenen Familie", () => {
  async function ownMapping() {
    return prisma.ingredientMapping.findFirstOrThrow({ where: { familyId: ctx.familyId, rawName: OEL_RAW } });
  }
  const ctxFor = (id: string) => ({ params: Promise.resolve({ id }) });

  it("GET liefert nur die der eigenen Familie", async () => {
    await prisma.ingredientMapping.create({
      data: { familyId: other.familyId, rawKey: `fremd ${s}`, rawName: `Fremd ${s}`, shoppingName: "Fremd" },
    });
    const res = await MAPPINGS();
    const body = (await res.json()) as { rawName: string }[];
    expect(body.map((m) => m.rawName)).toContain(OEL_RAW);
    expect(body.map((m) => m.rawName)).not.toContain(`Fremd ${s}`);
  });

  it("PATCH korrigiert den Namen, setzt source manual, und die Korrektur gilt beim Aktualisieren", async () => {
    const m = await ownMapping();
    const res = await MAPPING_PATCH(
      makeRequest("PATCH", `/api/family/ingredient-mappings/${m.id}`, { shoppingName: `Olivenöl, nativ ${s}` }),
      ctxFor(m.id)
    );
    expect(res.status).toBe(200);
    expect((await ownMapping()).source).toBe("manual");

    vi.mocked(assignShoppingNames).mockClear();
    expect((await refresh()).status).toBe(200);
    // Das Modell darf die Korrektur nicht überschreiben: es wird für den Rohnamen nicht gefragt.
    expect(assignShoppingNames).not.toHaveBeenCalled();
    expect((await ownMapping()).shoppingName).toBe(`Olivenöl, nativ ${s}`);
    expect(await rowOf(`Olivenöl, nativ ${s}`)).toHaveLength(1);
  });

  it("PATCH und DELETE auf eine fremde Zuordnung: 404, nichts geändert", async () => {
    const foreign = await prisma.ingredientMapping.create({
      data: { familyId: other.familyId, rawKey: `fremd2 ${s}`, rawName: `Fremd2 ${s}`, shoppingName: "Fremd" },
    });
    const patch = await MAPPING_PATCH(makeRequest("PATCH", "/x", { shoppingName: "Geklaut" }), ctxFor(foreign.id));
    expect(patch.status).toBe(404);
    const del = await MAPPING_DELETE(makeRequest("DELETE", "/x"), ctxFor(foreign.id));
    expect(del.status).toBe(404);
    const after = await prisma.ingredientMapping.findUniqueOrThrow({ where: { id: foreign.id } });
    expect(after.shoppingName).toBe("Fremd");
    expect(after.source).toBe("ai");
  });

  it("PATCH mit leerem Namen: 400", async () => {
    const m = await ownMapping();
    const res = await MAPPING_PATCH(makeRequest("PATCH", "/x", { shoppingName: "  " }), ctxFor(m.id));
    expect(res.status).toBe(400);
  });

  it("DELETE löscht die Zuordnung, das nächste Aktualisieren ordnet sie neu zu", async () => {
    const m = await ownMapping();
    expect((await MAPPING_DELETE(makeRequest("DELETE", "/x"), ctxFor(m.id))).status).toBe(200);
    vi.mocked(assignShoppingNames).mockClear();
    await refresh();
    expect(vi.mocked(assignShoppingNames).mock.calls[0][0]).toEqual([OEL_RAW]);
  });

  it("ohne Anmeldung: 401", async () => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null as never);
    expect((await MAPPINGS()).status).toBe(401);
  });
});
