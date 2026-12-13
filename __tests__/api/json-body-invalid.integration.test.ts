/**
 * Kaputtes JSON im Body (#303): Jede Web-Route, die einen JSON-Body liest,
 * antwortet 400 mit `invalid_input`, statt dass request.json() wirft und
 * Next.js eine 500 daraus macht.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { NextRequest } from "next/server";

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
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/r2", () => ({ getUploadUrl: vi.fn() }));

import { requireFamily, requireAuth } from "@/lib/auth-helpers";
import { createTestPrisma, seedTestFamily, cleanupTestFamily, type TestContext } from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const NIL = "00000000-0000-0000-0000-000000000000";
const idParams = { params: Promise.resolve({ id: NIL }) };

function withBody(method: string, path: string, body: string): NextRequest {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body,
  }) as unknown as NextRequest;
}

function broken(method: string, path: string): NextRequest {
  return withBody(method, path, "{nicht json");
}

type Handler = (req: NextRequest, ctx?: typeof idParams) => Promise<Response>;
const cases: Array<[string, string, string, string, () => Promise<Handler>]> = [
  ["POST", "ai/generate", "POST", "/api/ai/generate", async () => (await import("@/app/api/ai/generate/route")).POST],
  ["POST", "ai/scan", "POST", "/api/ai/scan", async () => (await import("@/app/api/ai/scan/route")).POST],
  ["POST", "calendar", "POST", "/api/calendar", async () => (await import("@/app/api/calendar/route")).POST],
  ["PATCH", "calendar", "PATCH", "/api/calendar", async () => (await import("@/app/api/calendar/route")).PATCH],
  ["POST", "family/invite/respond", "POST", "/api/family/invite/respond", async () => (await import("@/app/api/family/invite/respond/route")).POST],
  ["POST", "family/invite", "POST", "/api/family/invite", async () => (await import("@/app/api/family/invite/route")).POST],
  ["PUT", "family", "PUT", "/api/family", async () => (await import("@/app/api/family/route")).PUT],
  ["PUT", "recipes/[id]", "PUT", `/api/recipes/${NIL}`, async () => (await import("@/app/api/recipes/[id]/route")).PUT as Handler],
  ["POST", "recipes", "POST", "/api/recipes", async () => (await import("@/app/api/recipes/route")).POST],
  ["POST", "shopping/[id]/items", "POST", `/api/shopping/${NIL}/items`, async () => (await import("@/app/api/shopping/[id]/items/route")).POST as Handler],
  ["PATCH", "shopping/[id]/items", "PATCH", `/api/shopping/${NIL}/items`, async () => (await import("@/app/api/shopping/[id]/items/route")).PATCH as Handler],
  ["POST", "shopping", "POST", "/api/shopping", async () => (await import("@/app/api/shopping/route")).POST],
  ["PATCH", "shopping", "PATCH", `/api/shopping?id=${NIL}`, async () => (await import("@/app/api/shopping/route")).PATCH],
  ["PUT", "user", "PUT", "/api/user", async () => (await import("@/app/api/user/route")).PUT],
  ["POST", "upload", "POST", "/api/upload", async () => (await import("@/app/api/upload/route")).POST],
];

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

beforeEach(() => {
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  vi.mocked(requireAuth).mockResolvedValue(ctx.user);
});

describe("kaputter JSON-Body", () => {
  it.each(cases)("%s %s: 400 invalid_input", async (_m, _r, method, path, load) => {
    const handler = await load();
    const res = await handler(broken(method, path), idParams);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_input");
  });

  // Gültiges JSON, aber kein Objekt (#308): vorher griffen ai/generate, ai/scan,
  // family und upload direkt auf Felder zu und warfen (500).
  it.each(cases.flatMap((c) => ["null", "[]", "42", '"text"', "true"].map((v) => [c[0], c[1], v, c[2], c[3], c[4]] as const)))(
    "%s %s mit %s: 400 invalid_input",
    async (_m, _r, value, method, path, load) => {
      const handler = await load();
      const res = await handler(withBody(method, path, value), idParams);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("invalid_input");
    },
  );
});
