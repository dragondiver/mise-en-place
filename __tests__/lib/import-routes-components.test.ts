// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// PDF- und Text-Import ordnen die Schritte jetzt den Komponenten zu (#207).
// Alles Äußere ist gemockt; geprüft wird nur der Weg Route -> gemeinsame Funktion.

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", familyId: "f1", locale: "de" }),
  requireFamily: vi.fn().mockResolvedValue({ id: "u1", familyId: "f1", locale: "de" }),
  unauthorized: () => new Response("{}", { status: 401 }),
  badRequest: (m: string) => new Response(JSON.stringify({ error: m }), { status: 400 }),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/url-safety", () => ({ isPublicUrl: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/recipe-scraper", () => ({ scrapeRecipesFromUrl: vi.fn().mockResolvedValue({ recipes: [] }), ScrapeError: Error }));
vi.mock("unpdf", () => ({
  getDocumentProxy: vi.fn().mockResolvedValue({}),
  extractText: vi.fn().mockResolvedValue({ text: "x".repeat(80) }),
}));
vi.mock("@/lib/pdf-images", () => ({ extractImagesFromPdf: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/r2", () => ({
  getUploadUrl: vi.fn().mockResolvedValue({ signedUrl: "https://r2.example/x", publicUrl: "https://pub.example/x" }),
}));
vi.mock("@/lib/ai", () => ({
  extractRecipesWithAI: vi.fn(),
  classifyComponentsWithAI: vi.fn(),
}));

import { requireFamily } from "@/lib/auth-helpers";
import { extractRecipesWithAI, classifyComponentsWithAI } from "@/lib/ai";
import { POST as postPdf } from "@/app/api/recipes/import/pdf/route";
import { POST as postText } from "@/app/api/recipes/import/text/route";
import { POST as postPreview } from "@/app/api/recipes/import/preview/route";

type Out = {
  recipes: Array<{ components?: Array<{ name: string; ingredients: unknown[]; instructions: string[] }> }>;
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  vi.mocked(extractRecipesWithAI).mockResolvedValue([
    {
      title: "Burger mit Pommes und Dip",
      ingredients: ["a", "b", "c", "d", "e", "f"].map((name) => ({ name })),
      instructions: ["Burger braten.", "Pommes backen."],
    },
  ] as never);
  vi.mocked(classifyComponentsWithAI).mockResolvedValue([
    { name: "Burger", ingredientIndices: [0, 1, 2] },
    { name: "Pommes", ingredientIndices: [3, 4, 5] },
  ]);
});

function expectAssigned(data: Out) {
  const c = data.recipes[0].components!;
  expect(c.map((x) => x.name)).toEqual(["Burger", "Pommes"]);
  expect(c[0].instructions).toEqual(["Burger braten."]);
  expect(c[1].instructions).toEqual(["Pommes backen."]);
}

describe("Import-Routen ordnen Schritte den Komponenten zu", () => {
  it("Text-Route", async () => {
    const res = await postText(
      new NextRequest("http://localhost/api/recipes/import/text", {
        method: "POST",
        body: JSON.stringify({ text: "Burger mit Pommes und Dip, ein Rezept" }),
      })
    );
    expect(res.status).toBe(200);
    expectAssigned((await res.json()) as Out);
  });

  it.each([
    ["Text", () => postText(new NextRequest("http://localhost/api/recipes/import/text", { method: "POST", body: JSON.stringify({ text: "Burger mit Pommes und Dip, ein Rezept" }) }))],
    ["PDF", () => {
      const body = new FormData();
      body.append("file", new Blob(["pdf"], { type: "application/pdf" }), "r.pdf");
      return postPdf(new NextRequest("http://localhost/api/recipes/import/pdf", { method: "POST", body }));
    }],
    ["URL", () => postPreview(new NextRequest("http://localhost/api/recipes/import/preview", { method: "POST", body: JSON.stringify({ url: "https://example.com/r" }) }))],
  ])("%s-Import ohne Familie: 401, kein Modellaufruf (#401)", async (_name, call) => {
    vi.mocked(requireFamily).mockResolvedValueOnce(null);
    vi.mocked(extractRecipesWithAI).mockClear();
    expect((await call()).status).toBe(401);
    expect(extractRecipesWithAI).not.toHaveBeenCalled();
  });

  it("PDF-Route", async () => {
    const formData = new FormData();
    formData.append("file", new Blob(["pdf"], { type: "application/pdf" }), "r.pdf");
    const res = await postPdf(
      new NextRequest("http://localhost/api/recipes/import/pdf", { method: "POST", body: formData })
    );
    expect(res.status).toBe(200);
    expectAssigned((await res.json()) as Out);
  });
});
