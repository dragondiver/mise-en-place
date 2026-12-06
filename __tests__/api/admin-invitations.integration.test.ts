/**
 * Integration tests for POST /api/admin/invitations: Fehler kommen als Codes.
 * Only auth is mocked; Prisma and DB are real.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { createTestPrisma } = await import("../helpers/integration");
  return { prisma: createTestPrisma() };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

import { POST } from "@/app/api/admin/invitations/route";
import { requireAdmin } from "@/lib/auth-helpers";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, makeRequest, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const invite = (email: string) => POST(makeRequest("POST", "/api/admin/invitations", { email }));

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  vi.mocked(requireAdmin).mockResolvedValue({ ...ctx.user, role: "admin" } as never);
});

afterAll(async () => {
  await prisma.siteInvite.deleteMany({ where: { email: { contains: ctx.user.id } } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("POST /api/admin/invitations", () => {
  it("ungültige Adresse -> 400 invalid_email", async () => {
    const res = await invite("keine-mail");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_email");
  });

  it("Nutzer existiert bereits -> 400 user_exists", async () => {
    const res = await invite(ctx.user.email);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("user_exists");
  });

  it("neue Adresse -> 201", async () => {
    const res = await invite(`neu-${ctx.user.id}@test.example`);
    expect(res.status).toBe(201);
  });
});
