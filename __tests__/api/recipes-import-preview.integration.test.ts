import { describe, it, expect, vi, afterEach, beforeEach, afterAll } from "vitest";
import { POST } from "@/app/api/recipes/import/preview/route";
import { NextRequest } from "next/server";
import { createTestPrisma } from "../helpers/integration";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  requireFamily: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("@/lib/recipe-scraper", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/recipe-scraper")>()),
  scrapeRecipesFromUrl: vi.fn().mockResolvedValue({
    recipes: [{ title: "Testrezept", ingredients: [{ name: "Eier", amount: 3 }], instructions: ["Kochen."] }],
    via: "direct",
  }),
}));

// isPublicUrl resolves the hostname. Fixed answer so the test does not depend on
// real DNS, which sandboxes such as cloud sessions do not have.
vi.mock("node:dns/promises", () => ({
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

// The route counts calls per user in RateLimitLog (5 per minute). The mocked
// user is fixed, so leftovers from the previous run would produce a 429.
const prisma = createTestPrisma();
const RATE_LIMIT_WHERE = { userId: "u1", action: "recipes_import_preview" };

beforeEach(async () => {
  await prisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
  await prisma.$disconnect();
});

describe("POST /api/recipes/import/preview", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns scraped recipes for a valid URL", async () => {
    const req = new NextRequest("http://localhost/api/recipes/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/rezept" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json() as { recipes: Array<{ title: string }>; via: string };
    expect(data.recipes[0].title).toBe("Testrezept");
    expect(data.via).toBe("direct");
  });

  it("returns 400 for missing URL", async () => {
    const req = new NextRequest("http://localhost/api/recipes/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect((await POST(req)).status).toBe(400);
  });

  it("returns 400 for invalid URL", async () => {
    const req = new NextRequest("http://localhost/api/recipes/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "not-a-url" }),
    });
    expect((await POST(req)).status).toBe(400);
  });

  it("returns 401 for unauthenticated requests", async () => {
    const { requireFamily } = await import("@/lib/auth-helpers");
    vi.mocked(requireFamily).mockResolvedValueOnce(null);
    const req = new NextRequest("http://localhost/api/recipes/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/rezept" }),
    });
    expect((await POST(req)).status).toBe(401);
  });

  it("returns 502 when scraper throws", async () => {
    const { scrapeRecipesFromUrl } = await import("@/lib/recipe-scraper");
    vi.mocked(scrapeRecipesFromUrl).mockRejectedValueOnce(new Error("HTTP 404"));
    const req = new NextRequest("http://localhost/api/recipes/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/rezept" }),
    });
    expect((await POST(req)).status).toBe(502);
  });
});
