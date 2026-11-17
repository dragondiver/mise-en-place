/**
 * Integration tests for the OTP email-login flow:
 * POST /api/auth/send-code → stores hashed code, sends email (mocked)
 * consumeCode → verifies & invalidates
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  return { prisma: new PrismaClient({ adapter }) };
});

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

import { POST } from "@/app/api/auth/send-code/route";
import { consumeCode } from "@/lib/otp";
import { createTestPrisma, makeRequest } from "../helpers/integration";

const prisma = createTestPrisma();
const TEST_EMAIL = "otp-integration@test.example";
const OTHER_EMAIL = "otp-integration-other@test.example";

async function clean() {
  await prisma.verificationToken.deleteMany({ where: { identifier: TEST_EMAIL } });
  await prisma.rateLimitLog.deleteMany({
    where: {
      userId: { in: [TEST_EMAIL, OTHER_EMAIL] },
      action: { in: ["auth_send_code", "auth_verify_code_fail"] },
    },
  });
}

beforeAll(async () => {
  process.env.RESEND_API_KEY ??= "test-key";
});

afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await clean();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "mock" }), { status: 200 }));
});

describe("POST /api/auth/send-code", () => {
  it("rejects invalid email", async () => {
    const res = await POST(makeRequest("POST", "/api/auth/send-code", { email: "not-an-email" }) as never);
    expect(res.status).toBe(400);
  });

  it("creates verification token and sends email", async () => {
    const res = await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    const token = await prisma.verificationToken.findFirst({ where: { identifier: TEST_EMAIL } });
    expect(token).not.toBeNull();
    expect(token!.expires.getTime()).toBeGreaterThan(Date.now());
  });

  it("replaces existing token on resend", async () => {
    await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
    const first = await prisma.verificationToken.findFirst({ where: { identifier: TEST_EMAIL } });
    await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
    const tokens = await prisma.verificationToken.findMany({ where: { identifier: TEST_EMAIL } });
    expect(tokens).toHaveLength(1);
    expect(tokens[0].token).not.toBe(first!.token);
  });

  it("rate-limits after 3 requests per hour", async () => {
    for (let i = 0; i < 3; i++) {
      const ok = await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
      expect(ok.status).toBe(200);
    }
    const blocked = await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
    expect(blocked.status).toBe(429);
  });
});

describe("consumeCode", () => {
  it("rejects unknown code", async () => {
    const ok = await consumeCode(TEST_EMAIL, "000000");
    expect(ok).toBe(false);
  });

  it("accepts valid code once, then rejects on reuse", async () => {
    // Send code & extract it by mocking the email send to capture the code
    // We can't grab the plaintext from the DB (it's hashed), so we re-implement: store directly via lib.
    const { storeCode, generateCode } = await import("@/lib/otp");
    const code = generateCode();
    await storeCode(TEST_EMAIL, code);

    const first = await consumeCode(TEST_EMAIL, code);
    expect(first).toBe(true);

    const second = await consumeCode(TEST_EMAIL, code);
    expect(second).toBe(false);
  });

  it("rejects expired code", async () => {
    const { storeCode, generateCode } = await import("@/lib/otp");
    const code = generateCode();
    await storeCode(TEST_EMAIL, code);
    // Force expiry
    await prisma.verificationToken.updateMany({
      where: { identifier: TEST_EMAIL },
      data: { expires: new Date(Date.now() - 1000) },
    });
    const ok = await consumeCode(TEST_EMAIL, code);
    expect(ok).toBe(false);
  });

  describe("send limit reset", () => {
    const sendCount = (userId: string) =>
      prisma.rateLimitLog.count({ where: { userId, action: "auth_send_code" } });

    it("resets the send count for the address after a correct code, leaves other addresses alone", async () => {
      const { storeCode, generateCode } = await import("@/lib/otp");
      for (let i = 0; i < 3; i++) {
        await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
      }
      await prisma.rateLimitLog.create({ data: { userId: OTHER_EMAIL, action: "auth_send_code" } });
      expect(await sendCount(TEST_EMAIL)).toBe(3);

      const code = generateCode();
      await storeCode(TEST_EMAIL, code);
      expect(await consumeCode(TEST_EMAIL, code)).toBe(true);

      expect(await sendCount(TEST_EMAIL)).toBe(0);
      expect(await sendCount(OTHER_EMAIL)).toBe(1);
      const again = await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
      expect(again.status).toBe(200);
    });

    it("keeps the send count after a wrong code", async () => {
      const { storeCode, generateCode } = await import("@/lib/otp");
      for (let i = 0; i < 3; i++) {
        await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
      }
      await storeCode(TEST_EMAIL, generateCode());
      expect(await consumeCode(TEST_EMAIL, "not-the-code")).toBe(false);
      expect(await sendCount(TEST_EMAIL)).toBe(3);
    });

    it("keeps the send count after an expired code", async () => {
      const { storeCode, generateCode } = await import("@/lib/otp");
      await POST(makeRequest("POST", "/api/auth/send-code", { email: TEST_EMAIL }) as never);
      const code = generateCode();
      await storeCode(TEST_EMAIL, code);
      await prisma.verificationToken.updateMany({
        where: { identifier: TEST_EMAIL },
        data: { expires: new Date(Date.now() - 1000) },
      });
      expect(await consumeCode(TEST_EMAIL, code)).toBe(false);
      expect(await sendCount(TEST_EMAIL)).toBe(1);
    });
  });
});
