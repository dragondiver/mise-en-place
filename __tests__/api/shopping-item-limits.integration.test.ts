/**
 * POST /api/shopping/[id]/items: Namensgrenze aus dem Rezept-Schema, unbekannte
 * Warengruppe wird "Sonstiges" (#397). Nur die Auth ist gemockt.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  unauthorized: () => new Response("{}", { status: 401 }),
}));

import { POST } from "@/app/api/shopping/[id]/items/route";
import { requireFamily } from "@/lib/auth-helpers";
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

const add = (ingredientName: string, category?: string) =>
  POST(
    makeRequest("POST", `/api/shopping/${listId}/items`, { ingredientName, amount: 1, unit: "stueck", category }),
    { params: Promise.resolve({ id: listId }) },
  );

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  const list = await prisma.shoppingList.create({
    data: { familyId: ctx.familyId, name: "L", startDate: new Date("2026-12-21"), endDate: new Date("2026-12-27") },
  });
  listId = list.id;
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { contains: suffix } } });
  await prisma.$disconnect();
});

describe("POST /api/shopping/[id]/items (#397)", () => {
  it("nimmt 300 Zeichen an und lehnt 301 ab", async () => {
    const name = `Lang${suffix}`.padEnd(300, "x");
    expect((await add(name)).status).toBe(201);
    expect((await add(`${name}x`)).status).toBe(400);
  });

  it("macht aus einer unbekannten Warengruppe Sonstiges", async () => {
    const name = `Ware${suffix}`;
    expect((await add(name, "Obst und so")).status).toBe(201);
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { name } })).category).toBe("Sonstiges");
  });
});
