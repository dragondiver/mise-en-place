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

async function clean() {
  await prisma.verificationToken.deleteMany({ where: { identifier: TEST_EMAIL } });
  await prisma.rateLimitLog.deleteMany({
    where: { userId: TEST_EMAIL, action: { in: ["auth_send_code", "auth_verify_code_fail"] } },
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
});
