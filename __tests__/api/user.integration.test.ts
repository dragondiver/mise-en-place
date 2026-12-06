/**
 * Integration tests for the account email change:
 * POST /api/user/email-change → mails a code to the new address (mocked)
 * PUT  /api/user              → takes the new address only with that code
 */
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

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

import { PUT } from "@/app/api/user/route";
import { POST as sendEmailChangeCode } from "@/app/api/user/email-change/route";
import { requireAuth } from "@/lib/auth-helpers";
import { storeCode, generateCode } from "@/lib/otp";
import { emailChangeIdentifier } from "@/lib/email-change";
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

function newAddress(tag: string) {
  return `${tag}-${ctx.user.id}@test.example`;
}

async function issueCode(newEmail: string): Promise<string> {
  const code = generateCode();
  await storeCode(emailChangeIdentifier(ctx.user.id, newEmail), code);
  return code;
}

async function dbUser() {
  return prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
}

describe("email change", () => {
  const originalAdminEmails = process.env.ADMIN_EMAILS;

  beforeAll(async () => {
    ctx = await seedTestFamily(prisma);
    process.env.ADMIN_EMAILS = ADMIN_EMAIL;
    process.env.RESEND_API_KEY ??= "test-key";
  });

  beforeEach(async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ...ctx.user });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "mock" }), { status: 200 }));
    await prisma.user.update({ where: { id: ctx.user.id }, data: { email: ctx.user.email, emailVerified: null } });
    await prisma.verificationToken.deleteMany({ where: { identifier: { startsWith: `email-change:${ctx.user.id}:` } } });
    await prisma.rateLimitLog.deleteMany({ where: { userId: ctx.user.id } });
  });

  afterAll(async () => {
    process.env.ADMIN_EMAILS = originalAdminEmails;
    await prisma.rateLimitLog.deleteMany({ where: { userId: ctx.user.id } });
    await prisma.verificationToken.deleteMany({ where: { identifier: { startsWith: `email-change:${ctx.user.id}:` } } });
    await cleanupTestFamily(prisma, ctx.familyId);
    await prisma.$disconnect();
  });

  describe("POST /api/user/email-change", () => {
    it("mails a code to the new address and stores it against user + address", async () => {
      const target = newAddress("send");
      const res = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: target }));
      expect(res.status).toBe(200);

      expect(fetchMock).toHaveBeenCalledOnce();
      const sent = JSON.parse(fetchMock.mock.calls[0][1].body as string);
      expect(sent.to).toBe(target);
      expect(sent.subject).toMatch(/Code: \d{6}/);

      const token = await prisma.verificationToken.findFirst({
        where: { identifier: emailChangeIdentifier(ctx.user.id, target) },
      });
      expect(token).not.toBeNull();
      expect(token!.expires.getTime()).toBeGreaterThan(Date.now());

      // Nothing changes until the code comes back
      expect((await dbUser()).email).toBe(ctx.user.email);
    });

    it("rejects an ADMIN_EMAILS address without sending anything", async () => {
      const res = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: ADMIN_EMAIL.toUpperCase() }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("email_not_allowed");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects an address another user already has", async () => {
      const other = await seedTestFamily(prisma);
      try {
        const res = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: other.user.email }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe("email_in_use");
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        await cleanupTestFamily(prisma, other.familyId);
      }
    });

    it("rejects the current address", async () => {
      const res = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: ctx.user.email }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("email_unchanged");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects a malformed address with invalid_email", async () => {
      const res = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: "kein-mail" }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_email");
    });

    it("rate-limits after 3 requests per hour", async () => {
      for (let i = 0; i < 3; i++) {
        const ok = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: newAddress(`rl${i}`) }));
        expect(ok.status).toBe(200);
      }
      const blocked = await sendEmailChangeCode(makeRequest("POST", "/api/user/email-change", { email: newAddress("rl3") }));
      expect(blocked.status).toBe(429);
      expect((await blocked.json()).error).toBe("rate_limited");
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  describe("PUT /api/user", () => {
    it("still updates the name without a code", async () => {
      const res = await PUT(makeRequest("PUT", "/api/user", { name: "Neuer Name" }));
      expect(res.status).toBe(200);
      expect((await dbUser()).name).toBe("Neuer Name");
    });

    it("liefert invalid_input mit Feldfehlern bei ungültigen Feldern und no_valid_fields bei leerem Body", async () => {
      const bad = await PUT(makeRequest("PUT", "/api/user", { name: "" }));
      expect(bad.status).toBe(400);
      const body = await bad.json();
      expect(body.error).toBe("invalid_input");
      expect(body.fieldErrors).toHaveProperty("name");

      const empty = await PUT(makeRequest("PUT", "/api/user", {}));
      expect(empty.status).toBe(400);
      expect((await empty.json()).error).toBe("no_valid_fields");
    });

    it("refuses an email change without a code", async () => {
      const res = await PUT(makeRequest("PUT", "/api/user", { email: newAddress("nocode") }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("email_code_required");
      expect((await dbUser()).email).toBe(ctx.user.email);
    });

    it("refuses a wrong code and keeps the old address", async () => {
      const target = newAddress("wrong");
      const code = await issueCode(target);
      const wrong = code === "000000" ? "111111" : "000000";
      const res = await PUT(makeRequest("PUT", "/api/user", { email: target, code: wrong }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("email_code_invalid");
      expect((await dbUser()).email).toBe(ctx.user.email);
    });

    it("refuses a code that was issued for a different address", async () => {
      const code = await issueCode(newAddress("issued-for"));
      const res = await PUT(makeRequest("PUT", "/api/user", { email: newAddress("used-for"), code }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("email_code_invalid");
      expect((await dbUser()).email).toBe(ctx.user.email);
    });

    it("takes the new address with the right code, marks it verified, and burns the code", async () => {
      const target = newAddress("ok");
      const code = await issueCode(target);

      const res = await PUT(makeRequest("PUT", "/api/user", { email: target.toUpperCase(), code }));
      expect(res.status).toBe(200);

      const u = await dbUser();
      expect(u.email).toBe(target);
      expect(u.emailVerified).not.toBeNull();

      // Reusing the code must not work
      await prisma.user.update({ where: { id: ctx.user.id }, data: { email: ctx.user.email } });
      const again = await PUT(makeRequest("PUT", "/api/user", { email: target, code }));
      expect(again.status).toBe(400);
      expect((await again.json()).error).toBe("email_code_invalid");
      expect((await dbUser()).email).toBe(ctx.user.email);
    });

    it("re-checks ADMIN_EMAILS at confirmation time", async () => {
      const target = newAddress("late-admin");
      const code = await issueCode(target);
      process.env.ADMIN_EMAILS = `${ADMIN_EMAIL},${target}`;
      try {
        const res = await PUT(makeRequest("PUT", "/api/user", { email: target, code }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe("email_not_allowed");
        const u = await dbUser();
        expect(u.email).toBe(ctx.user.email);
        expect(u.role).toBe("user");
      } finally {
        process.env.ADMIN_EMAILS = ADMIN_EMAIL;
      }
    });
  });
});
