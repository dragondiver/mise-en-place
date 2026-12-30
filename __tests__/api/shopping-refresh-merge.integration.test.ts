/**
 * Integration tests: Zusammenführen über Wochenplan, App und Agent (#133)
 *
 * Egal ob ein Ei aus dem Wochenplan, aus der App oder von Elektra kommt: am
 * Ende steht pro Zutat und Einheit eine Zeile. "Aktualisieren" baut die
 * Wochenplan-Zeilen neu und darf dabei Hinzugefügtes weder verlieren noch
 * doppelt zählen.
 *
 * Gemockt sind nur Auth und die KI (Namen bleiben roh, Kategorien leer).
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
  assignShoppingNames: vi.fn().mockResolvedValue([]),
  categorizeIngredients: vi.fn().mockResolvedValue([]),
}));

import { POST as NEW_LIST, PATCH as REFRESH } from "@/app/api/shopping/route";
import { POST as APP_ADD } from "@/app/api/shopping/[id]/items/route";
import { POST as AGENT_ADD } from "@/app/api/agent/shopping/items/route";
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
let listId: string;

const suffix = Math.random().toString(36).slice(2, 8);
const EI = `Testei${suffix}`;
const TOMATE = `Testtomate${suffix}`;
const RANGE = { startDate: "2026-03-02", endDate: "2026-03-08" };

async function rows() {
  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId },
    include: { ingredient: true },
    orderBy: [{ unit: "asc" }],
  });
  return items.map((i) => ({
    name: i.ingredient.name,
    amount: Number(i.amount),
    unit: i.unit,
    manualAmount: Number(i.manualAmount),
    isManual: i.isManual,
  }));
}

const agentAdd = (body: Record<string, unknown>) =>
  AGENT_ADD(makeRequest("POST", "/api/agent/shopping/items", body));
const appAdd = (body: Record<string, unknown>) =>
  APP_ADD(makeRequest("POST", `/api/shopping/${listId}/items`, body), { params: Promise.resolve({ id: listId }) });
const refresh = () => REFRESH(makeRequest("PATCH", `/api/shopping?id=${listId}`, { language: "de" }));

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });

  // Wochenplan: ein Rezept mit 10 Ei und 900 g Tomate
  const recipe = await prisma.recipe.create({
    data: {
      title: "Shakshuka",
      servings: 2,
      instructions: ["Kochen"],
      familyId: ctx.familyId,
      createdById: ctx.user.id,
    },
  });
  for (const [name, amount, unit] of [[EI, 10, "stueck"], [TOMATE, 900, "g"]] as const) {
    const ing = await prisma.ingredient.create({ data: { name } });
    await prisma.recipeIngredient.create({ data: { recipeId: recipe.id, ingredientId: ing.id, amount, unit } });
  }
  await prisma.mealPlan.create({
    data: {
      familyId: ctx.familyId,
      recipeId: recipe.id,
      userId: ctx.user.id,
      date: new Date("2026-03-04"),
      mealType: "dinner",
      servings: 2,
    },
  });
});

beforeEach(async () => {
  // Sonst übernimmt die neue Liste (gewollt) das Hinzugefügte des vorigen Tests.
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  const res = await NEW_LIST(makeRequest("POST", "/api/shopping", { name: "Woche", ...RANGE }));
  expect(res.status).toBe(201);
  listId = (await res.json()).id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { startsWith: "Test", endsWith: suffix } } });
  await prisma.ingredient.deleteMany({ where: { name: { in: [`${EI}er`, `${TOMATE}n`] } } });
  await prisma.$disconnect();
});

describe("Zusammenführen über Wochenplan, App und Agent", () => {
  it("Elektra und App addieren auf die Wochenplan-Zeile: 10 + 1 + 2 Eier = 13", async () => {
    expect((await agentAdd({ name: `${EI}er`, amount: 1 })).status).toBe(201);
    expect((await appAdd({ ingredientName: `${EI}er`, amount: 2, unit: "stueck" })).status).toBe(201);

    const eier = (await rows()).filter((r) => r.unit === "stueck");
    expect(eier).toEqual([{ name: EI, amount: 13, unit: "stueck", manualAmount: 3, isManual: false }]);
  });

  it("ein Name nur aus Leerzeichen wird in der App abgewiesen (#382)", async () => {
    expect((await appAdd({ ingredientName: "  ", amount: 1, unit: "stueck" })).status).toBe(400);
    expect((await rows()).filter((r) => r.name === "")).toEqual([]);
  });

  it("Aktualisieren behält Hinzugefügtes und zählt nichts doppelt", async () => {
    await agentAdd({ name: `${EI}er`, amount: 1 });
    await appAdd({ ingredientName: EI, amount: 2, unit: "stueck" });

    for (let i = 0; i < 2; i++) {
      expect((await refresh()).status).toBe(200);
      const eier = (await rows()).filter((r) => r.unit === "stueck");
      expect(eier).toEqual([{ name: EI, amount: 13, unit: "stueck", manualAmount: 3, isManual: false }]);
    }
  });

  it("Aktualisieren räumt alte Doppelzeilen auf, andere Einheiten bleiben getrennt", async () => {
    // So stand es am 18.10. auf der Liste: vor dem Fix angelegte Einzelzeilen.
    const tomaten = await prisma.ingredient.create({ data: { name: `${TOMATE}n` } });
    const eier = await prisma.ingredient.create({ data: { name: `${EI}er` } });
    await prisma.shoppingItem.createMany({
      data: [
        { shoppingListId: listId, ingredientId: tomaten.id, amount: 2, unit: "stueck", isManual: true },
        { shoppingListId: listId, ingredientId: tomaten.id, amount: 1, unit: "stueck", isManual: true },
        { shoppingListId: listId, ingredientId: eier.id, amount: 1, unit: "stueck", isManual: true },
      ],
    });

    expect((await refresh()).status).toBe(200);

    const all = await rows();
    expect(all).toHaveLength(3);
    expect(all).toContainEqual({ name: TOMATE, amount: 900, unit: "g", manualAmount: 0, isManual: false });
    expect(all).toContainEqual({ name: `${TOMATE}n`, amount: 3, unit: "stueck", manualAmount: 0, isManual: true });
    expect(all).toContainEqual({ name: EI, amount: 11, unit: "stueck", manualAmount: 1, isManual: false });
  });

  it("0 Stück von Hand geht in der Wochenplan-Zeile 900 g auf und übersteht Aktualisieren (#373)", async () => {
    expect((await agentAdd({ name: `${TOMATE}n`, amount: 0, unit: "stueck" })).status).toBe(201);

    for (let i = 0; i < 2; i++) {
      const tomaten = (await rows()).filter((r) => r.name.startsWith(TOMATE));
      expect(tomaten).toEqual([{ name: TOMATE, amount: 900, unit: "g", manualAmount: 0, isManual: false }]);
      expect((await refresh()).status).toBe(200);
    }
  });

  it("Handeintrag 0 Stück in einer Wochenplan-Zeile trägt keinen manualAmount: ohne das Rezept verschwindet er (#373)", async () => {
    await agentAdd({ name: `${TOMATE}n`, amount: 0, unit: "stueck" });
    // Der Wochenplan gehört allen Tests dieser Datei: danach wieder herstellen.
    const plans = await prisma.mealPlan.findMany({ where: { familyId: ctx.familyId } });
    await prisma.mealPlan.deleteMany({ where: { familyId: ctx.familyId } });
    try {
      expect((await refresh()).status).toBe(200);
      expect((await rows()).filter((r) => r.name.startsWith(TOMATE))).toEqual([]);
    } finally {
      await prisma.mealPlan.createMany({ data: plans });
    }
  });

  it("abgehakte Handzeilen bleiben stehen und decken kein Rezept: 10 Eier geplant, 4 von Hand gekauft, 10 offen", async () => {
    const eier = await prisma.ingredient.create({ data: { name: `${EI}er` } }).catch(() =>
      prisma.ingredient.findUniqueOrThrow({ where: { name: `${EI}er` } })
    );
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: eier.id, amount: 4, unit: "stueck", isManual: true, checked: true },
    });

    await refresh();
    const stueck = (await rows()).filter((r) => r.unit === "stueck");
    expect(stueck.map((r) => [r.name, r.amount]).sort()).toEqual([[EI, 10], [`${EI}er`, 4]]);
  });

  it("eine neue Liste übernimmt das auf Wochenplan-Zeilen Hinzugefügte", async () => {
    await agentAdd({ name: `${EI}er`, amount: 2 });

    const res = await NEW_LIST(makeRequest("POST", "/api/shopping", { name: "Woche 2", ...RANGE }));
    listId = (await res.json()).id;

    const eier = (await rows()).filter((r) => r.unit === "stueck");
    expect(eier).toEqual([{ name: EI, amount: 12, unit: "stueck", manualAmount: 2, isManual: false }]);
  });
});

describe("Aktualisieren, während das Modell läuft (#382)", () => {
  // Der Modellaufruf dauert Sekunden. Kommt in der Zeit etwas per Telefon oder
  // MCP dazu, muss es danach noch da sein.
  const mitZwischenschritt = (schritt: () => Promise<unknown>) =>
    vi.mocked(assignShoppingNames).mockImplementationOnce(async () => {
      await schritt();
      return [];
    });

  it("eine Menge, die während des Modellaufrufs auf eine Wochenplan-Zeile kommt, bleibt", async () => {
    mitZwischenschritt(() => agentAdd({ name: EI, amount: 5 }));

    expect((await refresh()).status).toBe(200);

    const eier = (await rows()).filter((r) => r.unit === "stueck");
    expect(eier).toEqual([{ name: EI, amount: 15, unit: "stueck", manualAmount: 5, isManual: false }]);
  });

  it("eine Handzeile, die erst während des Modellaufrufs entsteht, bleibt unverändert", async () => {
    mitZwischenschritt(() => agentAdd({ name: `${TOMATE}n`, amount: 3, unit: "stueck" }));

    expect((await refresh()).status).toBe(200);

    const all = await rows();
    // Als Handzeile unter dem Namen der vorhandenen Zutat (Plural wird eingeordnet).
    expect(all).toContainEqual({ name: TOMATE, amount: 3, unit: "stueck", manualAmount: 0, isManual: true });
    expect(all).toContainEqual({ name: EI, amount: 10, unit: "stueck", manualAmount: 0, isManual: false });
  });
});
