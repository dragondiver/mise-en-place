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
