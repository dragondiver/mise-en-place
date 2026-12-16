/**
 * Integration tests for POST /api/ai/generate — the rate limit (issue #107).
 * The limit lives in RateLimitLog, so it must hold across a fresh module
 * load, i.e. a server restart or deploy.
 */
import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { generateRecipe } from "@/lib/ai";
import { createTestPrisma, makeRequest } from "../helpers/integration";

// Unique per run so parallel files and leftovers never share a counter.
const USER_ID = `ai-generate-${Date.now()}`;

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn().mockResolvedValue({ id: USER_ID, email: "g@test.example", familyId: "f1", name: "G", locale: "de", role: "user" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

vi.mock("@/lib/ai", () => ({
  generateRecipe: vi.fn().mockResolvedValue({ title: "Test Rezept", ingredients: [], instructions: [] }),
}));

const prisma = createTestPrisma();
const WHERE = { userId: USER_ID, action: "ai_generate" };

async function loadPost() {
  const { POST } = await import("@/app/api/ai/generate/route");
  return POST;
}

const request = () => makeRequest("POST", "/api/ai/generate", { cuisine: "italienisch" });

beforeEach(async () => {
  await prisma.rateLimitLog.deleteMany({ where: WHERE });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: WHERE });
  await prisma.$disconnect();
});

describe("POST /api/ai/generate rate limit", () => {
  it("laesst zehn Aufrufe pro Minute durch und lehnt den elften mit 429 ab", async () => {
    const POST = await loadPost();
    for (let i = 0; i < 10; i++) {
      expect((await POST(request())).status).toBe(200);
    }
    expect((await POST(request())).status).toBe(429);
    expect(await prisma.rateLimitLog.count({ where: WHERE })).toBe(10);
  });

  it("haelt das Limit ueber einen Neustart hinweg", async () => {
    let POST = await loadPost();
    for (let i = 0; i < 10; i++) {
      expect((await POST(request())).status).toBe(200);
    }

    // Fresh module state, as after a restart or deploy.
    vi.resetModules();
    POST = await loadPost();
    expect((await POST(request())).status).toBe(429);
  });
});

describe("POST /api/ai/generate preferences (issue #338)", () => {
  const post = async (preferences: unknown) => {
    const POST = await loadPost();
    vi.mocked(generateRecipe).mockClear();
    const res = await POST(makeRequest("POST", "/api/ai/generate", { preferences }));
    return { res, params: vi.mocked(generateRecipe).mock.calls[0]?.[0] };
  };

  it("schneidet einen langen Text auf 500 Zeichen ab, bevor er in den Prompt geht", async () => {
    const { res, params } = await post("x".repeat(5000));
    expect(res.status).toBe(200);
    expect(params?.preferences).toHaveLength(500);
  });

  it("laesst einen kurzen Text unveraendert", async () => {
    const { res, params } = await post("ohne Pilze");
    expect(res.status).toBe(200);
    expect(params?.preferences).toBe("ohne Pilze");
  });

  it("macht einen Wert, der kein String ist, zu undefined", async () => {
    const { res, params } = await post(12345);
    expect(res.status).toBe(200);
    expect(params?.preferences).toBeUndefined();
  });
});
