/**
 * Integration tests for DELETE /api/admin/users/[id]
 * Only auth is mocked; Prisma and DB are real.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { createTestPrisma } = await import("../helpers/integration");
  return { prisma: createTestPrisma() };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: vi.fn(),
  unauthorized: () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
}));

import { DELETE } from "@/app/api/admin/users/[id]/route";
import { requireAdmin } from "@/lib/auth-helpers";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;

function call(id: string) {
  return DELETE(makeRequest("DELETE", `/api/admin/users/${id}`), {
    params: Promise.resolve({ id }),
  });
}

async function addUser(suffix: string) {
  return prisma.user.create({
    data: {
      email: `admdel-${suffix}-${Math.random().toString(36).slice(2, 8)}@test.example`,
      name: "Zu löschen",
      passwordHash: "not-used-in-tests",
      familyId: ctx.familyId,
    },
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireAdmin).mockResolvedValue({ ...ctx.user, role: "admin" } as never);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("DELETE /api/admin/users/[id]", () => {
  it("löscht einen Nutzer ohne Rezepte (204)", async () => {
    const u = await addUser("plain");
    const res = await call(u.id);
    expect(res.status).toBe(204);
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
  });

  it("lehnt einen Nutzer mit Rezept ab (409), Zeile bleibt", async () => {
    const u = await addUser("recipe");
    await prisma.recipe.create({
      data: { title: "Bleibt", familyId: ctx.familyId, createdById: u.id, instructions: ["x"] },
    });
    const res = await call(u.id);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Rezepte, Wochenpläne oder verschickte Einladungen/);
    expect(await prisma.user.findUnique({ where: { id: u.id } })).not.toBeNull();
  });

  it("lehnt einen Nutzer mit verschickter Einladung ab (409), Zeile bleibt", async () => {
    const u = await addUser("invite");
    const inv = await prisma.invitation.create({
      data: { familyId: ctx.familyId, inviterId: u.id, inviteeEmail: "eingeladen@test.example" },
    });
    try {
      const res = await call(u.id);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/verschickte Einladungen/);
      expect(await prisma.user.findUnique({ where: { id: u.id } })).not.toBeNull();
    } finally {
      await prisma.invitation.delete({ where: { id: inv.id } });
    }
  });

  it("gibt 204 bei unbekannter ID", async () => {
    const res = await call("00000000-0000-0000-0000-000000000000");
    expect(res.status).toBe(204);
  });
});

describe("GET /api/admin/users: was beim Löschen mitgeht", () => {
  it("liefert Favoriten- und Notizzahl, auch für Notizen an fremden Rezepten", async () => {
    const { GET } = await import("@/app/api/admin/users/route");
    const u = await addUser("counts");
    const r1 = await prisma.recipe.create({
      data: { title: "Fremd 1", familyId: ctx.familyId, createdById: ctx.user.id, instructions: ["x"] },
    });
    const r2 = await prisma.recipe.create({
      data: { title: "Fremd 2", familyId: ctx.familyId, createdById: ctx.user.id, instructions: ["x"] },
    });
    await prisma.userFavorite.createMany({
      data: [{ userId: u.id, recipeId: r1.id }, { userId: u.id, recipeId: r2.id }],
    });
    await prisma.recipeNote.create({ data: { userId: u.id, recipeId: r1.id, text: "Notiz" } as never });
    const res = await GET();
    const row = (await res.json()).find((x: { id: string }) => x.id === u.id);
    expect(row.favoriteCount).toBe(2);
    expect(row.noteCount).toBe(1);
    // Nutzer ohne beides: Zahlen sind 0
    const plain = await addUser("zero");
    const row0 = (await (await GET()).json()).find((x: { id: string }) => x.id === plain.id);
    expect(row0.favoriteCount).toBe(0);
    expect(row0.noteCount).toBe(0);
  });

  it("lehnt Nicht-Admins ab (401)", async () => {
    const { GET } = await import("@/app/api/admin/users/route");
    vi.mocked(requireAdmin).mockResolvedValueOnce(null as never);
    expect((await GET()).status).toBe(401);
  });
});
