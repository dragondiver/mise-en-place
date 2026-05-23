import { describe, it, expect, vi, afterEach } from "vitest";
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
  afterEach(() => vi.restoreAllMocks());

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
});
