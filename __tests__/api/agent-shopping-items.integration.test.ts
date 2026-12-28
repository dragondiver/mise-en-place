/**
 * Integration tests for POST /api/agent/shopping/items (#133)
 *
 * Elektra und das KI-Telefon setzen Artikel über diese Route auf die Liste.
 * Steht dieselbe Zutat (auch in Singular/Plural) schon offen auf der Liste,
 * wird bei gleicher Einheit addiert statt eine zweite Zeile anzulegen.
 *
 * Nur die Agenten-Auth ist gemockt (externe Grenze). DB ist echt.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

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

import { POST } from "@/app/api/agent/shopping/items/route";
import { requireAgentAuth } from "@/lib/agent-auth";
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

// Eigene Zutatennamen pro Lauf, damit parallele Läufe sich nicht in die Quere kommen.
const suffix = Math.random().toString(36).slice(2, 8);
const TOMATE = `Testtomate${suffix}`;
const EI = `Testei${suffix}`;

async function addItem(body: Record<string, unknown>) {
  const res = await POST(makeRequest("POST", "/api/agent/shopping/items", body));
  return { status: res.status, body: await res.json() };
}

async function rows() {
  return prisma.shoppingItem.findMany({
    where: { shoppingListId: listId },
    include: { ingredient: true },
    orderBy: { createdAt: "asc" },
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireAgentAuth).mockResolvedValue({ familyId: ctx.familyId, userId: ctx.user.id });
});

beforeEach(async () => {
  await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
  const list = await prisma.shoppingList.create({
    data: {
      familyId: ctx.familyId,
      name: "Wocheneinkauf",
      startDate: new Date("2026-10-19"),
      endDate: new Date("2026-10-25"),
    },
  });
  listId = list.id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({
    where: { name: { in: [TOMATE, `${TOMATE}n`, EI, `${EI}er`, `${TOMATE}nmark`] } },
  });
  await prisma.$disconnect();
});

describe("POST /api/agent/shopping/items — Zusammenführen", () => {
  it("weist einen Namen nur aus Leerzeichen mit 400 ab und legt nichts an (#382)", async () => {
    const res = await addItem({ name: "   ", amount: 1 });
    expect(res.status).toBe(400);
    expect(await rows()).toHaveLength(0);
    expect(await prisma.ingredient.count({ where: { name: "" } })).toBe(0);
  });

  it("trimmt den Namen vor dem Anlegen (#382)", async () => {
    const res = await addItem({ name: `  ${TOMATE}  `, amount: 1 });
    expect(res.status).toBe(201);
    expect((await rows())[0].ingredient.name).toBe(TOMATE);
  });

  it("addiert bei gleicher Einheit und Plural/Singular: 2 + 1 Tomaten = 3", async () => {
    const first = await addItem({ name: `${TOMATE}n`, amount: 2 });
    const second = await addItem({ name: `${TOMATE}n` });

    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.amount).toBe("3");
    expect(await rows()).toHaveLength(1);
  });

  it("10 Eier + 1 Ei = 11 Eier, Name der bestehenden Zeile bleibt", async () => {
    await addItem({ name: `${EI}er`, amount: 10 });
    const res = await addItem({ name: EI, amount: 1 });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe(`${EI}er`);
    expect(res.body.amount).toBe("11");
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(Number(all[0].amount)).toBe(11);
  });

  it("andere Einheit gibt eine neue Zeile, ohne Umrechnung", async () => {
    await addItem({ name: TOMATE, amount: 900, unit: "g" });
    const res = await addItem({ name: `${TOMATE}n`, amount: 3, unit: "stueck" });

    expect(res.status).toBe(201);
    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all.map((r) => [r.unit, Number(r.amount)])).toEqual([["g", 900], ["stueck", 3]]);
    // Die neue Zeile nutzt die Zutat, die schon auf der Liste steht.
    expect(res.body.name).toBe(TOMATE);
  });

  it("abgehakte Zeilen werden nicht zusammengeführt (heutiges Verhalten)", async () => {
    const first = await addItem({ name: `${TOMATE}n`, amount: 2 });
    await prisma.shoppingItem.update({ where: { id: first.body.id }, data: { checked: true } });

    const res = await addItem({ name: `${TOMATE}n`, amount: 1 });
    expect(res.body.id).not.toBe(first.body.id);
    expect(res.body.amount).toBe("1");
    expect(await rows()).toHaveLength(2);
  });

  it("verschiedene Zutaten bleiben getrennt", async () => {
    await addItem({ name: TOMATE, amount: 1 });
    await addItem({ name: `${TOMATE}nmark`, amount: 1 });
    expect(await rows()).toHaveLength(2);
  });

  it("Antwortform bleibt gleich, beim Anlegen und beim Zusammenführen", async () => {
    const created = await addItem({ name: `${TOMATE}n`, amount: 2 });
    const merged = await addItem({ name: TOMATE, amount: 1 });

    for (const res of [created, merged]) {
      expect(res.status).toBe(201);
      expect(Object.keys(res.body).sort()).toEqual(["amount", "id", "listId", "listName", "name", "unit"]);
      expect(res.body.listId).toBe(listId);
      expect(res.body.listName).toBe("Wocheneinkauf");
      expect(res.body.unit).toBe("stueck");
      expect(typeof res.body.amount).toBe("string");
    }
    expect(merged.body.amount).toBe("3");
  });
});

describe("POST /api/agent/shopping/items — Menge 0 (#373)", () => {
  it("0 Stück geht in der Zeile 6 EL auf, auch wenn die Einheit nicht passt", async () => {
    const first = await addItem({ name: TOMATE, amount: 6, unit: "el" });
    const res = await addItem({ name: `${TOMATE}n`, amount: 0, unit: "stueck" });

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(first.body.id);
    expect(res.body.amount).toBe("6");
    expect(res.body.unit).toBe("el");
    expect(await rows()).toHaveLength(1);
  });

  it("6 EL kommt zur Zeile 0 Stück: die Zeile übernimmt Einheit und Menge", async () => {
    const first = await addItem({ name: TOMATE, amount: 0, unit: "stueck" });
    const res = await addItem({ name: `${TOMATE}n`, amount: 6, unit: "el" });

    expect(res.body.id).toBe(first.body.id);
    expect(res.body.amount).toBe("6");
    expect(res.body.unit).toBe("el");
    const all = await rows();
    expect(all).toHaveLength(1);
    expect([all[0].unit, Number(all[0].amount)]).toEqual(["el", 6]);
  });

  it("Zeile derselben Einheitenklasse hat Vorrang: 3 Bund erhöht die Bund-Zeile, nicht die 0-Zeile", async () => {
    const ing = await prisma.ingredient.upsert({ where: { name: TOMATE }, update: {}, create: { name: TOMATE } });
    await prisma.shoppingItem.createMany({
      data: [
        { shoppingListId: listId, ingredientId: ing.id, amount: 0, unit: "stueck", isManual: true },
        { shoppingListId: listId, ingredientId: ing.id, amount: 2, unit: "bund", isManual: true },
      ],
    });
    const res = await addItem({ name: TOMATE, amount: 3, unit: "bund" });
    expect(res.body.amount).toBe("5");
    const all = await rows();
    // createMany gibt beiden Zeilen dasselbe createdAt: Reihenfolge nicht voraussetzen.
    expect(all.map((r) => [r.unit, Number(r.amount)]).sort()).toEqual([["bund", 5], ["stueck", 0]]);
  });

  it("drei Zeilen (6 EL, 2 Bund, dann 0 Stück): EL und Bund bleiben getrennt, 0 Stück legt keine Zeile an", async () => {
    await addItem({ name: TOMATE, amount: 6, unit: "el" });
    await addItem({ name: TOMATE, amount: 2, unit: "bund" });
    await addItem({ name: TOMATE, amount: 0, unit: "stueck" });
    const all = await rows();
    expect(all.map((r) => [r.unit, Number(r.amount)]).sort()).toEqual([["bund", 2], ["el", 6]]);
  });

  it("1 Stück bleibt eine echte Menge und gibt eine eigene Zeile", async () => {
    await addItem({ name: TOMATE, amount: 6, unit: "el" });
    await addItem({ name: TOMATE, amount: 1, unit: "stueck" });
    expect(await rows()).toHaveLength(2);
  });

  it("eine abgehakte Zeile bleibt unberührt: 0 Stück legt daneben eine neue Zeile an", async () => {
    const first = await addItem({ name: TOMATE, amount: 6, unit: "el" });
    await prisma.shoppingItem.update({ where: { id: first.body.id }, data: { checked: true } });
    const res = await addItem({ name: TOMATE, amount: 0, unit: "stueck" });
    expect(res.body.id).not.toBe(first.body.id);
    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all[0].checked).toBe(true);
    expect(Number(all[0].amount)).toBe(6);
  });
});

// Gleichzeitige Aufrufe auf eine 0-Zeile (#373): keine Menge darf verloren
// gehen und keine Einheit vermischt werden. Ob eine oder zwei Zeilen daraus
// werden, ist egal, die Summe je Einheit zählt.
describe("POST /api/agent/shopping/items — gleichzeitig auf eine 0-Zeile (#373)", () => {
  const RUNS = 8;

  async function zeroRow() {
    const ing = await prisma.ingredient.upsert({ where: { name: TOMATE }, update: {}, create: { name: TOMATE } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: ing.id, amount: 0, unit: "stueck", isManual: true },
    });
  }

  async function sums() {
    const out: Record<string, number> = {};
    for (const r of await rows()) out[r.unit] = (out[r.unit] ?? 0) + Number(r.amount);
    return out;
  }

  it(`2 EL + 3 EL gleichzeitig ergeben 5 EL (${RUNS} Läufe)`, async () => {
    for (let i = 0; i < RUNS; i++) {
      await prisma.shoppingItem.deleteMany({ where: { shoppingListId: listId } });
      await zeroRow();
      await Promise.all([
        addItem({ name: TOMATE, amount: 2, unit: "el" }),
        addItem({ name: TOMATE, amount: 3, unit: "el" }),
      ]);
      expect(await sums()).toEqual({ el: 5 });
    }
  });

  it(`2 EL + 3 Bund gleichzeitig verlieren nichts (${RUNS} Läufe)`, async () => {
    for (let i = 0; i < RUNS; i++) {
      await prisma.shoppingItem.deleteMany({ where: { shoppingListId: listId } });
      await zeroRow();
      await Promise.all([
        addItem({ name: TOMATE, amount: 2, unit: "el" }),
        addItem({ name: TOMATE, amount: 3, unit: "bund" }),
      ]);
      expect(await sums()).toEqual({ el: 2, bund: 3 });
    }
  });

  it(`1 Stück + 2 EL gleichzeitig: nichts verloren, nichts vermischt (${RUNS} Läufe)`, async () => {
    for (let i = 0; i < RUNS; i++) {
      await prisma.shoppingItem.deleteMany({ where: { shoppingListId: listId } });
      await zeroRow();
      await Promise.all([
        addItem({ name: TOMATE, amount: 1, unit: "stueck" }),
        addItem({ name: TOMATE, amount: 2, unit: "el" }),
      ]);
      expect(await sums()).toEqual({ stueck: 1, el: 2 });
    }
  });
});

// Ein Body, der kein JSON ist, ist ein Fehler des Aufrufers: 400 mit einem
// Satz, keine 500 (#200, wie #197 bei den Rezepten).
describe("Body ist kein JSON", () => {
  it("POST /api/agent/shopping/items antwortet mit 400 und legt nichts an", async () => {
    const kaputt = new Request("http://localhost/api/agent/shopping/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: `{"name": "${TOMATE}",`,
    }) as unknown as Parameters<typeof POST>[0];

    const res = await POST(kaputt);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["error"]);
    expect(typeof body.error).toBe("string");
    expect(await rows()).toHaveLength(0);
  });
});

describe("POST /api/agent/shopping/items: Grenzen (#397)", () => {
  it("nimmt 300 Zeichen an und lehnt 301 ab", async () => {
    const name = `Lang${suffix}`.padEnd(300, "x");
    expect((await addItem({ name })).status).toBe(201);
    expect((await addItem({ name: `${name}x` })).status).toBe(400);
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
    await prisma.ingredient.deleteMany({ where: { name } });
  });

  it.each([["Obst und so"], [null]])("macht aus der Warengruppe %s Sonstiges, ohne abzulehnen", async (category) => {
    const name = `Kategorie${suffix}${String(category).length}`;
    expect((await addItem({ name, category })).status).toBe(201);
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { name } })).category).toBe("Sonstiges");
    await prisma.shoppingList.deleteMany({ where: { familyId: ctx.familyId } });
    await prisma.ingredient.deleteMany({ where: { name } });
  });
});
