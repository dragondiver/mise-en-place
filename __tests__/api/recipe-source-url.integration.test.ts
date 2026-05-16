import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de" }),
  requireFamily: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de" }),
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
  estimateNutrition: vi.fn().mockResolvedValue(null),
  normalizeIngredientNames: vi.fn().mockResolvedValue([]),
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

vi.mock("@/lib/pdf-images", () => ({
  extractFirstImageFromPdf: vi.fn().mockResolvedValue(null),
}));

describe("POST /api/recipes/import/pdf — sourceUrl", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    // Mock /api/upload returning signed URL
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ signedUrl: "https://r2.example.com/signed", publicUrl: "https://r2.example.com/file.pdf" }),
    } as Response);
    // Mock R2 PUT
    mockFetch.mockResolvedValueOnce({ ok: true } as Response);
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
    const body = await res.json() as { recipes: unknown[]; sourceUrl?: string };
    expect(body.sourceUrl).toBe("https://r2.example.com/file.pdf");
    expect(body.recipes).toHaveLength(1);
  });
});
