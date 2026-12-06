// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import { API_ERROR_CODES, IMPORT_ERROR_CODES, translateApiError, apiError, invalidInput } from "@/lib/api-errors";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", familyId: "f1", locale: "de" }),
  requireFamily: vi.fn().mockResolvedValue({ id: "u1", familyId: "f1", locale: "de" }),
  unauthorized: () => new Response("{}", { status: 401 }),
  badRequest: (m: string) => new Response(JSON.stringify({ error: m }), { status: 400 }),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/r2", () => ({ getUploadUrl: vi.fn() }));
vi.mock("@/lib/recipe-scraper", async (orig) => ({
  ...(await orig<typeof import("@/lib/recipe-scraper")>()),
  scrapeRecipesFromUrl: vi.fn(),
}));
vi.mock("@/lib/ai", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai")>()),
  extractRecipesWithAI: vi.fn().mockRejectedValue(new Error("Anthropic kaputt")),
  translateRecipe: vi.fn(),
}));

vi.mock("@/lib/url-safety", () => ({ isPublicUrl: vi.fn().mockResolvedValue(true) }));

// Übersetzer wie next-intl: t(key) löst "a.b" im Nachrichtenbaum auf, t.has(key) prüft nur.
function translator(messages: Record<string, unknown>) {
  const lookup = (key: string) =>
    key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages);
  const t = ((key: string) => String(lookup(key) ?? key)) as ((key: string) => string) & { has: (key: string) => boolean };
  t.has = (key: string) => typeof lookup(key) === "string";
  return t;
}

describe("translateApiError", () => {
  const tDe = translator(de.apiErrors);
  const tEn = translator(en.apiErrors);

  it("übersetzt einen bekannten Code in de und en", () => {
    expect(translateApiError(tDe, "pdf_too_large", "Fallback")).toBe("Die PDF ist zu groß (maximal 10 MB).");
    expect(translateApiError(tEn, "pdf_too_large", "Fallback")).toBe("The PDF is too large (max. 10 MB).");
    expect(translateApiError(tDe, "invalid_input", "Fallback")).toBe("Die Eingaben sind unvollständig oder ungültig.");
    expect(translateApiError(tEn, "email_in_use", "Fallback")).toBe("This email address is already in use.");
  });

  it("bildet unbekannte, fehlende und fremde Werte auf den Fallback ab", () => {
    expect(translateApiError(tDe, "gibt_es_nicht", "Fallback")).toBe("Fallback");
    expect(translateApiError(tDe, undefined, "Fallback")).toBe("Fallback");
    expect(translateApiError(tDe, "Rate limit exceeded", "Fallback")).toBe("Fallback");
    expect(translateApiError(tDe, "Unauthorized", "Fallback")).toBe("Fallback");
    expect(translateApiError(tDe, '{"email":["Invalid email"]}', "Fallback")).toBe("Fallback");
    expect(translateApiError(tDe, "toString", "Fallback")).toBe("Fallback");
  });

  it("ein bekannter Code ohne Text im Katalog ergibt den Fallback (Gegenprobe)", () => {
    const ohneText = translator({});
    expect(translateApiError(ohneText, "invalid_input", "Fallback")).toBe("Fallback");
  });

  it("hat jeder Code einen Text in beiden Sprachen, und beide Dateien dieselben Schlüssel", () => {
    expect(Object.keys(de.apiErrors).sort()).toEqual([...API_ERROR_CODES].sort());
    expect(Object.keys(en.apiErrors).sort()).toEqual([...API_ERROR_CODES].sort());
    for (const code of API_ERROR_CODES) {
      expect(translateApiError(tDe, code, "FALLBACK")).not.toBe("FALLBACK");
      expect(translateApiError(tEn, code, "FALLBACK")).not.toBe("FALLBACK");
    }
    expect(API_ERROR_CODES).toEqual(expect.arrayContaining([...IMPORT_ERROR_CODES]));
  });

  it("apiError und invalidInput liefern Code und Status; Feldfehler bleiben erhalten", async () => {
    const res = apiError("not_found", 404);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
    const inv = invalidInput({ title: ["Required"] });
    expect(inv.status).toBe(400);
    expect(await inv.json()).toEqual({ error: "invalid_input", fieldErrors: { title: ["Required"] } });
  });
});

describe("Import-Routen liefern Codes", () => {
  const post = (path: string, body: unknown) =>
    new NextRequest(`http://localhost/api/recipes/import/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("text: zu kurzer Text -> invalid_text (400); KI-Fehler -> text_failed (502) ohne Rohtext", async () => {
    const { POST } = await import("@/app/api/recipes/import/text/route");
    const short = await POST(post("text", { text: "x" }));
    expect(short.status).toBe(400);
    expect((await short.json()).error).toBe("invalid_text");
    const failed = await POST(post("text", { text: "x".repeat(40) }));
    expect(failed.status).toBe(502);
    expect((await failed.json()).error).toBe("text_failed");
  });

  it("rate limit -> rate_limited (429) in allen vier Routen", async () => {
    const { checkRateLimit } = await import("@/lib/rate-limit");
    const routes = {
      text: () => import("@/app/api/recipes/import/text/route"),
      preview: () => import("@/app/api/recipes/import/preview/route"),
      translate: () => import("@/app/api/recipes/import/translate/route"),
    };
    for (const [path, load] of Object.entries(routes)) {
      vi.mocked(checkRateLimit).mockResolvedValueOnce(false);
      const { POST } = await load();
      const res = await POST(post(path, {}));
      expect(res.status).toBe(429);
      expect((await res.json()).error).toBe("rate_limited");
    }
    vi.mocked(checkRateLimit).mockResolvedValueOnce(false);
    const { POST: pdf } = await import("@/app/api/recipes/import/pdf/route");
    const res = await pdf(new NextRequest("http://localhost/api/recipes/import/pdf", { method: "POST", body: new FormData() }));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("rate_limited");
  });

  it("translate: fehlendes Rezept -> invalid_recipe; Fehlschlag -> translation_failed (502 und 500)", async () => {
    const { POST } = await import("@/app/api/recipes/import/translate/route");
    const { translateRecipe, TranslationFailedError } = await import("@/lib/ai");
    const bad = await POST(post("translate", {}));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("invalid_recipe");

    vi.mocked(translateRecipe).mockRejectedValueOnce(new TranslationFailedError("x"));
    const r502 = await POST(post("translate", { recipe: { title: "t" } }));
    expect(r502.status).toBe(502);
    expect(await r502.json()).toEqual({ error: "translation_failed", translated: false });

    vi.mocked(translateRecipe).mockRejectedValueOnce(new Error("boom"));
    const r500 = await POST(post("translate", { recipe: { title: "t" } }));
    expect(r500.status).toBe(500);
    expect((await r500.json()).error).toBe("translation_failed");
  });

  it("preview: unbekannter Fehler -> fetch_failed, ScrapeError -> eigener Code", async () => {
    const { POST } = await import("@/app/api/recipes/import/preview/route");
    const { scrapeRecipesFromUrl, ScrapeError } = await import("@/lib/recipe-scraper");
    vi.mocked(scrapeRecipesFromUrl).mockRejectedValueOnce(new Error("ECONNRESET"));
    expect((await (await POST(post("preview", { url: "https://example.com/r" }))).json()).error).toBe("fetch_failed");
    vi.mocked(scrapeRecipesFromUrl).mockRejectedValueOnce(new ScrapeError("ai_extraction_failed", "x"));
    expect((await (await POST(post("preview", { url: "https://example.com/r" }))).json()).error).toBe("ai_extraction_failed");
    const { isPublicUrl } = await import("@/lib/url-safety");
    vi.mocked(isPublicUrl).mockResolvedValueOnce(false);
    const priv = await POST(post("preview", { url: "http://localhost/x" }));
    expect(priv.status).toBe(400);
    expect((await priv.json()).error).toBe("url_not_public");
  });
});
