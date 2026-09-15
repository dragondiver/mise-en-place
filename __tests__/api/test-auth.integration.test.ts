/**
 * Integration tests for the E2E auth bypass gate:
 * GET  /api/auth/test-signin  and  DELETE /api/auth/test-cleanup
 * answer 403 unless ALLOW_TEST_AUTH=true AND DATABASE_URL names the E2E
 * database (mise_test). The routes read process.env at request time, so
 * each test sets the two variables and restores them afterwards.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  return { prisma: new PrismaClient({ adapter }) };
});

import { GET as testSignin } from "@/app/api/auth/test-signin/route";
import { DELETE as testCleanup } from "@/app/api/auth/test-cleanup/route";
import { E2E_DATABASE_NAME } from "@/lib/test-auth";
import { createTestPrisma } from "../helpers/integration";

const prisma = createTestPrisma();
const TEST_EMAIL = `e2e-gate-${Math.random().toString(36).slice(2, 8)}@test.example`;

const E2E_DB_URL = `postgresql://postgres:postgres@localhost:5432/${E2E_DATABASE_NAME}`;
const OTHER_DB_URL = "postgresql://postgres:postgres@localhost:5432/rezepte";
// Contains the E2E name as user, host and query value — but not as database.
const DECOY_DB_URL = `postgresql://${E2E_DATABASE_NAME}:pw@${E2E_DATABASE_NAME}.example:5432/rezepte?app=${E2E_DATABASE_NAME}`;

const originalEnv = {
  ALLOW_TEST_AUTH: process.env.ALLOW_TEST_AUTH,
  DATABASE_URL: process.env.DATABASE_URL,
};

function setGateEnv(allow: string | undefined, databaseUrl: string | undefined) {
  if (allow === undefined) delete process.env.ALLOW_TEST_AUTH;
  else process.env.ALLOW_TEST_AUTH = allow;
  if (databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = databaseUrl;
}

async function removeTestUser() {
  const user = await prisma.user.findUnique({ where: { email: TEST_EMAIL }, select: { familyId: true } });
  if (!user) return;
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  if (user.familyId) await prisma.family.deleteMany({ where: { id: user.familyId } });
}

beforeAll(() => {
  process.env.AUTH_SECRET ??= "integration-test-secret";
});

afterEach(() => {
  setGateEnv(originalEnv.ALLOW_TEST_AUTH, originalEnv.DATABASE_URL);
});

afterAll(async () => {
  await removeTestUser();
  await prisma.$disconnect();
});

// The routes read req.nextUrl, which a plain Request lacks — build real NextRequests.
const signinReq = () =>
  new NextRequest(`http://localhost/api/auth/test-signin?email=${encodeURIComponent(TEST_EMAIL)}`);
const cleanupReq = () =>
  new NextRequest(`http://localhost/api/auth/test-cleanup?email=${encodeURIComponent(TEST_EMAIL)}`, { method: "DELETE" });

describe("test-auth gate (ALLOW_TEST_AUTH + DATABASE_URL)", () => {
  it("test-signin answers 403 when ALLOW_TEST_AUTH is unset, even against the E2E database", async () => {
    setGateEnv(undefined, E2E_DB_URL);
    const res = await testSignin(signinReq());
    expect(res.status).toBe(403);
    expect(await prisma.user.findUnique({ where: { email: TEST_EMAIL } })).toBeNull();
  });

  it("test-signin answers 403 with ALLOW_TEST_AUTH=true but another database name", async () => {
    setGateEnv("true", OTHER_DB_URL);
    const res = await testSignin(signinReq());
    expect(res.status).toBe(403);
    expect(await prisma.user.findUnique({ where: { email: TEST_EMAIL } })).toBeNull();
  });

  it("test-signin answers 403 when the E2E name appears only outside the path", async () => {
    setGateEnv("true", DECOY_DB_URL);
    const res = await testSignin(signinReq());
    expect(res.status).toBe(403);
  });

  it("test-signin answers 403 with ALLOW_TEST_AUTH=true but no DATABASE_URL", async () => {
    setGateEnv("true", undefined);
    const res = await testSignin(signinReq());
    expect(res.status).toBe(403);
  });

  it("test-cleanup answers 403 with ALLOW_TEST_AUTH=true but another database name", async () => {
    setGateEnv("true", OTHER_DB_URL);
    const res = await testCleanup(cleanupReq());
    expect(res.status).toBe(403);
  });

  it("test-cleanup answers 403 when ALLOW_TEST_AUTH is unset", async () => {
    setGateEnv(undefined, E2E_DB_URL);
    const res = await testCleanup(cleanupReq());
    expect(res.status).toBe(403);
  });

  it("both routes work with ALLOW_TEST_AUTH=true and the E2E database", async () => {
    setGateEnv("true", E2E_DB_URL);

    const signin = await testSignin(signinReq());
    expect(signin.status).toBe(307);
    expect(signin.headers.get("set-cookie")).toContain("authjs.session-token=");
    const created = await prisma.user.findUnique({ where: { email: TEST_EMAIL }, select: { familyId: true } });
    expect(created).not.toBeNull();

    const cleanup = await testCleanup(cleanupReq());
    expect(cleanup.status).toBe(200);
    expect(await cleanup.json()).toEqual({ ok: true });
    expect(await prisma.user.findUnique({ where: { email: TEST_EMAIL } })).toBeNull();
    expect(await prisma.family.findUnique({ where: { id: created!.familyId! } })).toBeNull();
  });
});
