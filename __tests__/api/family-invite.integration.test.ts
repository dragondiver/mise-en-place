/**
 * Integration tests for POST /api/family/invite — the invitation mail is best
 * effort (issue #116). A failed send, whether Resend answers without a JSON
 * body or fetch itself throws, must not turn the request into a 500 once the
 * invitation is stored.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

import { POST } from "@/app/api/family/invite/route";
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

const invite = (email: string) => POST(makeRequest("POST", "/api/family/invite", { email }));

async function pendingInvitations(email: string) {
  return prisma.invitation.count({
    where: { familyId: ctx.familyId, inviteeEmail: email, status: "pending" },
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  process.env.RESEND_API_KEY ??= "test-key";
});

beforeEach(async () => {
  vi.mocked(requireFamily).mockResolvedValue({ ...ctx.user });
  fetchMock.mockReset();
  await prisma.invitation.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.rateLimitLog.deleteMany({ where: { userId: ctx.user.id } });
});

afterAll(async () => {
  await prisma.invitation.deleteMany({ where: { familyId: ctx.familyId } });
  await prisma.rateLimitLog.deleteMany({ where: { userId: ctx.user.id } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("POST /api/family/invite, Fehlercodes", () => {
  const codeOf = async (res: Response) => ({ status: res.status, error: (await res.json()).error });

  it("ungültige Adresse -> 400 invalid_email", async () => {
    expect(await codeOf(await invite("keine-mail"))).toEqual({ status: 400, error: "invalid_email" });
  });

  it("sich selbst einladen -> 400 cannot_invite_self", async () => {
    expect(await codeOf(await invite(ctx.user.email))).toEqual({ status: 400, error: "cannot_invite_self" });
  });

  it("Mitglied der eigenen Familie -> 400 already_in_family", async () => {
    const member = await prisma.user.create({
      data: { email: `member-${ctx.user.id}@test.example`, name: "M", familyId: ctx.familyId, passwordHash: "x" },
    });
    try {
      expect(await codeOf(await invite(member.email))).toEqual({ status: 400, error: "already_in_family" });
    } finally {
      await prisma.user.delete({ where: { id: member.id } });
    }
  });

  it("mehr als 10 Einladungen pro Stunde -> 429 rate_limited", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "mock" }), { status: 200 }));
    for (let i = 0; i < 10; i++) expect((await invite(`rl${i}-${ctx.user.id}@test.example`)).status).toBe(200);
    expect(await codeOf(await invite(`rl10-${ctx.user.id}@test.example`))).toEqual({ status: 429, error: "rate_limited" });
  });
});

describe("POST /api/family/invite, Mailversand schlaegt fehl", () => {
  it("antwortet 200 und legt die Einladung an, wenn Resend ohne JSON antwortet", async () => {
    const email = `nojson-${ctx.user.id}@test.example`;
    fetchMock.mockResolvedValue(new Response("<html>Bad Gateway</html>", { status: 502 }));

    const res = await invite(email);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await pendingInvitations(email)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("antwortet 200 und legt die Einladung an, wenn fetch wirft", async () => {
    const email = `throws-${ctx.user.id}@test.example`;
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const res = await invite(email);

    expect(res.status).toBe(200);
    expect(await pendingInvitations(email)).toBe(1);
  });

  it("antwortet auch beim erneuten Einladen 200, wenn der Versand scheitert", async () => {
    const email = `resend-${ctx.user.id}@test.example`;
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "mock" }), { status: 200 }));
    expect((await invite(email)).status).toBe(200);

    // Second call takes the "existing pending invitation" branch.
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const res = await invite(email);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await pendingInvitations(email)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
