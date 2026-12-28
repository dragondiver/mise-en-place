import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  requireFamily: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("unpdf", () => ({
  getDocumentProxy: vi.fn().mockResolvedValue({}),
  extractText: vi.fn().mockResolvedValue({ text: "Zutaten: 200g Mehl, 100g Zucker, 3 Eier\nZubereitung: Alles gut mischen und backen." }),
}));

vi.mock("@/lib/ai", () => ({
  extractRecipesWithAI: vi.fn().mockResolvedValue([
    { title: "Test PDF Rezept", ingredients: [{ name: "Mehl", amount: 200, unit: "g" }], instructions: ["Alles mischen."] },
  ]),
  classifyComponentsWithAI: vi.fn().mockResolvedValue(null),
  estimateNutrition: vi.fn().mockResolvedValue(null),
  assignShoppingNames: vi.fn().mockResolvedValue([]),
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// Ein Bild aus dem PDF, damit der Bildweg der Route (Upload, imageCandidates,
// imageUrl) mitläuft. Der alte Mock hieß extractFirstImageFromPdf, das es nicht
// mehr gibt; die Route lief dann in "PDF image extraction failed".
vi.mock("@/lib/pdf-images", () => ({
  extractImagesFromPdf: vi.fn().mockResolvedValue([Buffer.from("fake-jpeg")]),
}));

// The PDF-import route uploads straight to R2 via lib/r2's getUploadUrl
// (a presigned PUT), not via a self-fetch to /api/upload — mock that
// directly instead of mocking a JSON response on the fetch stub below.
vi.mock("@/lib/r2", () => ({
  getUploadUrl: vi.fn().mockResolvedValue({
    signedUrl: "https://r2.example.com/signed",
    publicUrl: "https://r2.example.com/file.pdf",
  }),
}));

// ── Integration: Prisma + real DB ────────────────────────────────────────────

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({
    adapter,
    transactionOptions: { maxWait: 10000, timeout: 30000 },
  });
  return { prisma };
});

import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";
import { requireFamily } from "@/lib/auth-helpers";

const testPrisma = createTestPrisma();

describe("POST /api/recipes — sourceUrl stored", () => {
  let ctx: TestContext;

  beforeAll(async () => {
    mockFetch.mockReset();
    ctx = await seedTestFamily(testPrisma);
    vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  });

  afterAll(async () => {
    await testPrisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
    await cleanupTestFamily(testPrisma, ctx.familyId);
    await testPrisma.$disconnect();
  });

  it("stores sourceUrl when provided", async () => {
    const { POST } = await import("@/app/api/recipes/route");
    const req = makeRequest("POST", "/api/recipes", {
      title: "Quellenrezept",
      servings: 2,
      instructions: ["Kochen"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "l", category: "Sonstiges" }],
      sourceUrl: "https://example.com/rezept",
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json() as { id: string; sourceUrl?: string };
    expect(body.sourceUrl).toBe("https://example.com/rezept");
  });

  it("sourceUrl is null when not provided", async () => {
    const { POST } = await import("@/app/api/recipes/route");
    const req = makeRequest("POST", "/api/recipes", {
      title: "Ohne Quelle",
      servings: 2,
      instructions: ["Kochen"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "l", category: "Sonstiges" }],
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json() as { id: string; sourceUrl?: string | null };
    expect(body.sourceUrl ?? null).toBeNull();
  });

  it("PUT changes sourceUrl, keeps it when omitted and clears it with null (#421)", async () => {
    const { PUT } = await import("@/app/api/recipes/[id]/route");
    const { POST } = await import("@/app/api/recipes/route");
    const createRes = await POST(makeRequest("POST", "/api/recipes", {
      title: "Mit Quelle",
      servings: 2,
      instructions: ["Kochen"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "l", category: "Sonstiges" }],
      sourceUrl: "https://original.com",
    }));
    const { id } = await createRes.json() as { id: string };
    const put = async (body: Record<string, unknown>) => {
      const res = await PUT(makeRequest("PUT", `/api/recipes/${id}`, body), { params: Promise.resolve({ id }) });
      expect(res.status).toBe(200);
      return (await testPrisma.recipe.findUnique({ where: { id } }))?.sourceUrl;
    };

    expect(await put({ sourceUrl: "Omas Kochbuch, S. 12" })).toBe("Omas Kochbuch, S. 12");
    expect(await put({ title: "Neuer Titel" })).toBe("Omas Kochbuch, S. 12");
    expect(await put({ sourceUrl: null })).toBeNull();
  });
});

// ── PDF import describe block (existing) ─────────────────────────────────────

// The PDF route counts calls per user in RateLimitLog (5 per minute) and the
// mocked user is fixed, so leftovers from the previous run would give a 429.
const RATE_LIMIT_WHERE = { userId: "u1", action: "recipes_import_pdf" };

afterAll(async () => {
  await testPrisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
});

describe("POST /api/recipes/import/pdf — sourceUrl", () => {
  beforeEach(async () => {
    await testPrisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
    mockFetch.mockReset();
    // Only the presigned PUTs to R2 (image, then PDF) go through the global
    // fetch mock (see the @/lib/r2 mock above for the signed/public URL).
    mockFetch.mockResolvedValue({ ok: true } as Response);
  });

  it("returns sourceUrl in response", async () => {
    const { POST } = await import("@/app/api/recipes/import/pdf/route");

    const pdfContent = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    const file = new File([pdfContent], "rezept.pdf", { type: "application/pdf" });
    const form = new FormData();
    form.append("file", file);

    const req = new NextRequest("http://localhost/api/recipes/import/pdf", {
      method: "POST",
      body: form,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json() as {
      recipes: Array<{ imageUrl?: string }>;
      sourceUrl?: string;
      imageCandidates: string[];
    };
    expect(body.sourceUrl).toBe("https://r2.example.com/file.pdf");
    expect(body.recipes).toHaveLength(1);
    // Bildweg: das extrahierte Bild wurde hochgeladen und ist vorgewählt.
    expect(body.imageCandidates).toEqual(["https://r2.example.com/file.pdf"]);
    expect(body.recipes[0].imageUrl).toBe("https://r2.example.com/file.pdf");
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
