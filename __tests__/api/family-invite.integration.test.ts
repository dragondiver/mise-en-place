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
