import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 30000 } });
  return { prisma };
});

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

import { PUT } from "@/app/api/user/route";
import { requireAuth } from "@/lib/auth-helpers";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const ADMIN_EMAIL = "admin-guard-test@test.example";

describe("PUT /api/user — email change cannot grant admin", () => {
  const originalAdminEmails = process.env.ADMIN_EMAILS;

  beforeAll(async () => {
    ctx = await seedTestFamily(prisma);
    process.env.ADMIN_EMAILS = ADMIN_EMAIL;
  });

  beforeEach(() => {
    vi.mocked(requireAuth).mockResolvedValue(ctx.user);
  });

  afterAll(async () => {
    process.env.ADMIN_EMAILS = originalAdminEmails;
    await cleanupTestFamily(prisma, ctx.familyId);
    await prisma.$disconnect();
  });

  it("rejects self-service changes to an ADMIN_EMAILS address", async () => {
    const req = makeRequest("PUT", "/api/user", { email: ADMIN_EMAIL });
    const res = await PUT(req);
    expect(res.status).toBe(400);

    const dbUser = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    expect(dbUser?.email).toBe(ctx.user.email);
    expect(dbUser?.role).toBe("user");
  });

  it("rejects an ADMIN_EMAILS address regardless of case", async () => {
    const req = makeRequest("PUT", "/api/user", { email: ADMIN_EMAIL.toUpperCase() });
    const res = await PUT(req);
    expect(res.status).toBe(400);
  });

  it("clears emailVerified when changing to an ordinary address", async () => {
    await prisma.user.update({ where: { id: ctx.user.id }, data: { emailVerified: new Date() } });

    const newEmail = `changed-${ctx.user.id}@test.example`;
    const req = makeRequest("PUT", "/api/user", { email: newEmail });
    const res = await PUT(req);
    expect(res.status).toBe(200);

    const dbUser = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    expect(dbUser?.email).toBe(newEmail);
    expect(dbUser?.emailVerified).toBeNull();
  });
});
