import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { POST } from "@/app/api/recipes/import/pdf/route";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

vi.mock("unpdf", () => ({
  getDocumentProxy: vi.fn().mockResolvedValue({}),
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

function makePdfRequest(): NextRequest {
  const content = "fake pdf content";
  const blob = new Blob([content], { type: "application/pdf" });
  const formData = new FormData();
  formData.append("file", blob, "recipe.pdf");

  return new NextRequest("http://localhost/api/recipes/import/pdf", {
    method: "POST",
    body: formData,
  });
}

describe("POST /api/recipes/import/pdf", () => {
  beforeEach(() => {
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
    expect(vi.mocked(getUploadUrl)).toHaveBeenCalledWith(expect.stringMatching(/^recipes\/.+\.pdf$/), "application/pdf");
  });

  it("uploads an extracted image to R2 and sets it as the recipe's imageUrl", async () => {
    const { extractFirstImageFromPdf } = await import("@/lib/pdf-images");
    vi.mocked(extractFirstImageFromPdf).mockResolvedValueOnce(Buffer.from("fake-jpeg"));

    const res = await POST(makePdfRequest());
    expect(res.status).toBe(200);
    const data = await res.json() as { recipes: Array<{ imageUrl?: string }> };
    expect(data.recipes[0].imageUrl).toMatch(/^https:\/\/pub\.example\/recipes\/.+\.jpg$/);

    const { getUploadUrl } = await import("@/lib/r2");
    expect(vi.mocked(getUploadUrl)).toHaveBeenCalledWith(expect.stringMatching(/^recipes\/.+\.jpg$/), "image/jpeg");
  });
});
