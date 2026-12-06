import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { POST } from "@/app/api/recipes/import/pdf/route";
import { NextRequest } from "next/server";
import { createTestPrisma } from "../helpers/integration";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

vi.mock("unpdf", () => ({
  // Like the real pdfjs, detach the buffer it is handed — so the route must
  // hand it a copy, not the buffer it later uploads.
  getDocumentProxy: vi.fn().mockImplementation(async (data: Uint8Array) => {
    structuredClone(data.buffer, { transfer: [data.buffer] });
    return {};
  }),
  extractText: vi.fn().mockResolvedValue({ text: "Zutaten: 200g Mehl, 100g Zucker, 50ml Wasser\nZubereitung: Alles gut mischen und backen." }),
}));

vi.mock("@/lib/ai", () => ({
  extractRecipesWithAI: vi.fn().mockResolvedValue([
    { title: "Test Rezept", ingredients: [{ name: "Mehl", amount: 200, unit: "g" }], instructions: ["Alles mischen."] },
  ]),
  classifyComponentsWithAI: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/pdf-images", () => ({
  extractFirstImageFromPdf: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/r2", () => ({
  getUploadUrl: vi.fn().mockImplementation(async (key: string) => ({
    signedUrl: `https://r2.example/${key}?signed=1`,
    publicUrl: `https://pub.example/${key}`,
  })),
}));

const PDF_CONTENT = "fake pdf content";

function makePdfRequest(): NextRequest {
  const blob = new Blob([PDF_CONTENT], { type: "application/pdf" });
  const formData = new FormData();
  formData.append("file", blob, "recipe.pdf");

  return new NextRequest("http://localhost/api/recipes/import/pdf", {
    method: "POST",
    body: formData,
  });
}

// The route counts calls per user in RateLimitLog (5 per minute). The mocked
// user is fixed, so leftovers from the previous run would produce a 429.
const prisma = createTestPrisma();
const RATE_LIMIT_WHERE = { userId: "u1", action: "recipes_import_pdf" };

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
  await prisma.$disconnect();
});

describe("POST /api/recipes/import/pdf", () => {
  beforeEach(async () => {
    await prisma.rateLimitLog.deleteMany({ where: RATE_LIMIT_WHERE });
    // The route uploads to R2 via presigned PUT URLs (see lib/r2 mock above);
    // stub the PUT itself so those non-fatal upload branches succeed.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns extracted recipes without imageUrl when no image in PDF", async () => {
    const res = await POST(makePdfRequest());
    expect(res.status).toBe(200);
    const data = await res.json() as { recipes: Array<{ title: string; imageUrl?: string }> };
    expect(data.recipes[0].title).toBe("Test Rezept");
    expect(data.recipes[0].imageUrl).toBeUndefined();
  });

  it("still returns recipes when image extraction throws", async () => {
    const { extractFirstImageFromPdf } = await import("@/lib/pdf-images");
    vi.mocked(extractFirstImageFromPdf).mockRejectedValueOnce(new Error("pdfjs error"));

    const res = await POST(makePdfRequest());
    expect(res.status).toBe(200);
    const data = await res.json() as { recipes: Array<{ title: string }> };
    expect(data.recipes[0].title).toBe("Test Rezept");
  });

  // Regression test: these uploads used to go through a self-fetch to
  // /api/upload, which never carried the caller's session cookie (always
  // 401) and, for the PDF itself, used a content type /api/upload doesn't
  // allow (always 400) — so sourceUrl/imageUrl silently never came back.
  it("uploads the original PDF to R2 and returns its public url as sourceUrl", async () => {
    const res = await POST(makePdfRequest());
    expect(res.status).toBe(200);
    const data = await res.json() as { sourceUrl?: string };
    expect(data.sourceUrl).toMatch(/^https:\/\/pub\.example\/recipes\/.+\.pdf$/);

    const { getUploadUrl } = await import("@/lib/r2");
    expect(vi.mocked(getUploadUrl)).toHaveBeenCalledWith(
      expect.stringMatching(/^recipes\/.+\.pdf$/), "application/pdf", PDF_CONTENT.length,
    );

    // The signed Content-Length (issue #91) must match the bytes actually
    // PUT, or R2 rejects the upload. pdfjs detaching the route's buffer used
    // to make this PUT throw, so sourceUrl never came back in production.
    // (Asserted here rather than in a test of its own: the route allows 5
    // calls per minute for the mocked user across all integration files.)
    const put = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes(".pdf"));
    expect((put![1]!.body as ArrayBuffer).byteLength).toBe(PDF_CONTENT.length);
  });

  it("uploads an extracted image to R2 and sets it as the recipe's imageUrl", async () => {
    const { extractFirstImageFromPdf } = await import("@/lib/pdf-images");
    vi.mocked(extractFirstImageFromPdf).mockResolvedValueOnce(Buffer.from("fake-jpeg"));

    const res = await POST(makePdfRequest());
    expect(res.status).toBe(200);
    const data = await res.json() as { recipes: Array<{ imageUrl?: string }> };
    expect(data.recipes[0].imageUrl).toMatch(/^https:\/\/pub\.example\/recipes\/.+\.jpg$/);

    const { getUploadUrl } = await import("@/lib/r2");
    expect(vi.mocked(getUploadUrl)).toHaveBeenCalledWith(
      expect.stringMatching(/^recipes\/.+\.jpg$/), "image/jpeg", Buffer.from("fake-jpeg").byteLength,
    );
  });

  it("meldet eine Nicht-PDF-Datei mit dem Code pdf_wrong_type", async () => {
    const formData = new FormData();
    formData.append("file", new Blob(["x"], { type: "text/plain" }), "a.txt");
    const res = await POST(new NextRequest("http://localhost/api/recipes/import/pdf", { method: "POST", body: formData }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("pdf_wrong_type");
  });

  it("meldet fehlende Datei mit pdf_missing und zu große mit pdf_too_large", async () => {
    const empty = await POST(
      new NextRequest("http://localhost/api/recipes/import/pdf", { method: "POST", body: new FormData() }),
    );
    expect(empty.status).toBe(400);
    expect((await empty.json()).error).toBe("pdf_missing");

    const formData = new FormData();
    formData.append("file", new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "application/pdf" }), "big.pdf");
    const big = await POST(new NextRequest("http://localhost/api/recipes/import/pdf", { method: "POST", body: formData }));
    expect(big.status).toBe(400);
    expect((await big.json()).error).toBe("pdf_too_large");
  });
});
