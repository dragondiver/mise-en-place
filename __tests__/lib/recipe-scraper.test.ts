import { describe, it, expect, vi } from "vitest";
import { parseDuration, parseIngredient, extractRecipesFromHtml, extractOgImage, scrapeRecipesFromUrl } from "@/lib/recipe-scraper";

// isPublicUrl resolves the hostname. Fixed answer so the test does not depend on
// real DNS, which sandboxes such as cloud sessions do not have.
vi.mock("node:dns/promises", () => ({
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));

describe("parseDuration", () => {
  it("parses minutes only", () => expect(parseDuration("PT30M")).toBe(30));
  it("parses hours only", () => expect(parseDuration("PT1H")).toBe(60));
  it("parses hours and minutes", () => expect(parseDuration("PT1H30M")).toBe(90));
  it("returns undefined for undefined", () => expect(parseDuration(undefined)).toBeUndefined());
  it("returns undefined for invalid string", () => expect(parseDuration("invalid")).toBeUndefined());
});

describe("parseIngredient", () => {
  it("parses amount and unit without space", () => {
    expect(parseIngredient("200g Mehl")).toMatchObject({ name: "Mehl", amount: 200, unit: "g" });
  });
  it("parses amount and unit with space", () => {
    expect(parseIngredient("200 g Mehl")).toMatchObject({ name: "Mehl", amount: 200, unit: "g" });
  });
  it("parses EL unit", () => {
    expect(parseIngredient("2 EL Olivenöl")).toMatchObject({ name: "Olivenöl", amount: 2, unit: "el" });
  });
  it("parses count without unit", () => {
    expect(parseIngredient("3 Eier")).toMatchObject({ name: "Eier", amount: 3 });
  });
  it("handles no amount", () => {
    expect(parseIngredient("Salz nach Geschmack")).toMatchObject({ name: "Salz nach Geschmack" });
  });
  it("handles comma decimal", () => {
    expect(parseIngredient("0,5 kg Kartoffeln")).toMatchObject({ name: "Kartoffeln", amount: 0.5, unit: "kg" });
  });
  it("handles range amounts — takes lower bound", () => {
    expect(parseIngredient("5-6 EL Olivenöl")).toMatchObject({ name: "Olivenöl", amount: 5, unit: "el" });
  });
  it("parses Handvoll as its own unit (#160)", () => {
    expect(parseIngredient("4 Handvoll frisch geriebener Parmesan")).toMatchObject({
      name: "frisch geriebener Parmesan", amount: 4, unit: "handvoll",
    });
  });
  it("keeps an unknown unit word in the name instead of dropping it (#160)", () => {
    expect(parseIngredient("1 Glas Kapern")).toEqual({ name: "Glas Kapern", amount: 1, unit: undefined });
    expect(parseIngredient("3 große Eier")).toEqual({ name: "große Eier", amount: 3, unit: undefined });
  });
  // Die Tabelle aus #417 und die Festlegungen dazu.
  it.each([
    ["1/2 TL Salz", 0.5, "tl", "Salz"],
    ["½ TL Salz", 0.5, "tl", "Salz"],
    ["½TL Salz", 0.5, "tl", "Salz"],
    ["1 1/2 EL Öl", 1.5, "el", "Öl"],
    ["1½ EL Öl", 1.5, "el", "Öl"],
    ["1 ½ EL Öl", 1.5, "el", "Öl"],
    ["1,5 EL Öl", 1.5, "el", "Öl"],
    ["2 - 3 Eier", 2, undefined, "Eier"],
    ["2–3 Eier", 2, undefined, "Eier"],
    ["½-1 TL Zimt", 0.5, "tl", "Zimt"],
    ["1 - 1 1/2 l Milch", 1, "l", "Milch"],
    ["1.000 g Mehl", "1.000", "g", "Mehl"],
    ["ca. 200 g Mehl", "ca. 200", "g", "Mehl"],
    ["ca.200g Mehl", "ca.200", "g", "Mehl"],
    ["Ca. 2-3 Eier", "Ca. 2-3", undefined, "Eier"],
    ["1.000,5 g Mehl", "1.000,5", "g", "Mehl"],
    ["1/2 Bund Petersilie", 0.5, "bund", "Petersilie"],
  ])("liest %j (#417)", (text, amount, unit, name) => {
    expect(parseIngredient(text)).toEqual({ name, amount, unit });
  });

  it.each(["3-Korn Brot", "etwas Salz", "ca. eine Prise Salz", "Für 2-3 Personen:"])("lässt %j im Namen", (text) => {
    expect(parseIngredient(text)).toEqual({ name: text });
  });

  it.each([
    ["1-1/2 cups flour", 1.5, undefined, "cups flour"],
    ["2-1/4 TL Salz", 2.25, "tl", "Salz"],
    ["1-½ EL Öl", 1.5, "el", "Öl"],
    ["1-1 1/2 l Milch", 1, "l", "Milch"],
    ["3-2 Eier", "3-2", undefined, "Eier"],
    ["1 - 1/2 TL Salz", "1 - 1/2", "tl", "Salz"],
    ["2 bis 3 Eier", 2, undefined, "Eier"],
    ["½ bis 1 TL Zimt", 0.5, "tl", "Zimt"],
    ["1⁄2 TL Salz", 0.5, "tl", "Salz"],
    ["1&#8260;2 TL Salz", 0.5, "tl", "Salz"],
    ["&frac12; TL Salz", 0.5, "tl", "Salz"],
    ["&frac14; TL Salz", 0.25, "tl", "Salz"],
    ["1&frac34; l Milch", 1.75, "l", "Milch"],
    ["&#189; TL Salz", 0.5, "tl", "Salz"],
    ["&#xBD; TL Salz", 0.5, "tl", "Salz"],
    ["1 000 g Mehl", "1 000", "g", "Mehl"],
    ["1\u202f000 g Mehl", "1 000", "g", "Mehl"],
    ["1&nbsp;000,5 g Mehl", "1 000,5", "g", "Mehl"],
    ["2x Eier", 2, undefined, "Eier"],
    ["2 x Eier", 2, undefined, "Eier"],
    ["2 × Eier", 2, undefined, "Eier"],
    ["2 x 400 g Tomaten", 2, undefined, "x 400 g Tomaten"],
  ])("liest die Schreibweise %j (#417)", (text, amount, unit, name) => {
    expect(parseIngredient(text)).toEqual({ name, amount, unit });
  });

  it.each(["24/7 Gewürz", "3/2 TL Salz"])("liest %j nicht als Menge", (text) => {
    expect(parseIngredient(text)).toEqual({ name: text });
  });

  it("decodes HTML entities in ingredient names", () => {
    expect(parseIngredient("Salz &amp; frischer Pfeffer")).toMatchObject({ name: "Salz & frischer Pfeffer" });
  });
});

const RECIPE_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Recipe",
  "name": "Apfelkuchen",
  "description": "Ein leckerer Kuchen",
  "recipeIngredient": ["3 Äpfel", "200g Mehl", "2 EL Zucker"],
  "recipeInstructions": [
    { "@type": "HowToStep", "text": "Äpfel schälen." },
    { "@type": "HowToStep", "text": "Teig rühren." },
  ],
  "prepTime": "PT20M",
  "cookTime": "PT40M",
  "recipeYield": "8",
});

describe("extractRecipesFromHtml", () => {
  it("extracts recipe from JSON-LD script tag", () => {
    const html = `<html><head><script type="application/ld+json">${RECIPE_LD}</script></head></html>`;
    const recipes = extractRecipesFromHtml(html);
    expect(recipes).toHaveLength(1);
    expect(recipes[0].title).toBe("Apfelkuchen");
    expect(recipes[0].prepTime).toBe(20);
    expect(recipes[0].cookTime).toBe(40);
    expect(recipes[0].servings).toBe(8);
    expect(recipes[0].instructions).toEqual(["Äpfel schälen.", "Teig rühren."]);
    expect(recipes[0].ingredients).toHaveLength(3);
  });

  it("extracts recipes from @graph array", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", "name": "Site" },
        { "@type": "Recipe", "name": "Torte", "recipeIngredient": ["2 Eier"], "recipeInstructions": ["Backen."] },
      ],
    })}</script></head></html>`;
    const recipes = extractRecipesFromHtml(html);
    expect(recipes).toHaveLength(1);
    expect(recipes[0].title).toBe("Torte");
  });

  it("returns empty array when no recipes found", () => {
    expect(extractRecipesFromHtml("<html><body>No recipes</body></html>")).toHaveLength(0);
  });


  it("handles multiple JSON-LD blocks", () => {
    const html = `<html><head>
      <script type="application/ld+json">{"@type":"WebSite","name":"Test"}</script>
      <script type="application/ld+json">${RECIPE_LD}</script>
    </head></html>`;
    expect(extractRecipesFromHtml(html)).toHaveLength(1);
  });

  it("handles plain string instructions", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      "name": "Test",
      "recipeIngredient": ["1 Ei"],
      "recipeInstructions": "Ei kochen.\nFertig.",
    })}</script></head></html>`;
    expect(extractRecipesFromHtml(html)[0].instructions).toEqual(["Ei kochen.", "Fertig."]);
  });
});

describe("extractOgImage", () => {
  it("extracts og:image when property comes before content", () => {
    const html = `<meta property="og:image" content="https://example.com/photo.jpg">`;
    expect(extractOgImage(html)).toBe("https://example.com/photo.jpg");
  });

  it("extracts og:image when content comes before property", () => {
    const html = `<meta content="https://example.com/photo.jpg" property="og:image">`;
    expect(extractOgImage(html)).toBe("https://example.com/photo.jpg");
  });

  it("returns undefined when no og:image present", () => {
    expect(extractOgImage("<html><head></head></html>")).toBeUndefined();
  });

  it("returns undefined for relative URLs", () => {
    const html = `<meta property="og:image" content="/images/photo.jpg">`;
    expect(extractOgImage(html)).toBeUndefined();
  });

  it("handles single quotes in meta tag", () => {
    const html = `<meta property='og:image' content='https://example.com/photo.jpg'>`;
    expect(extractOgImage(html)).toBe("https://example.com/photo.jpg");
  });
});

describe("scrapeRecipesFromUrl — ScrapeResult", () => {
  it("gibt via: direct zurück bei erfolgreichem Direktzugriff", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(`<html><head><script type="application/ld+json">${JSON.stringify({
        "@type": "Recipe", "name": "Test", "recipeIngredient": ["1 Ei"], "recipeInstructions": ["Kochen."]
      })}</script></head></html>`, { status: 200 })
    );
    vi.stubGlobal("fetch", mockFetch);
    const result = await scrapeRecipesFromUrl("https://example.com/rezept");
    expect(result.via).toBe("direct");
    expect(result.recipes[0].title).toBe("Test");
    vi.unstubAllGlobals();
  });
});

describe("scrapeRecipesFromUrl — KI-Fehler (#204)", () => {
  it("meldet bei 403 und KI-Fehler nicht 'blockiert' und loggt URL und Quelle", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.resetModules();
    vi.doMock("@/lib/ai", () => ({
      extractRecipesWithAI: vi.fn().mockRejectedValue(new Error("AI response was not readable JSON")),
    }));
    const page = `<html><body>${"Rezepttext ".repeat(30)}</body></html>`;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (u: string) =>
        String(u).startsWith("https://r.jina.ai/")
          ? new Response("# markdown", { status: 200 })
          : new Response(page, { status: 403 })
      )
    );
    const { scrapeRecipesFromUrl: scrape } = await import("@/lib/recipe-scraper");
    await expect(scrape("https://example.com/r")).rejects.toMatchObject({ code: "ai_extraction_failed" });
    const logged = JSON.stringify(err.mock.calls);
    expect(logged).toContain("https://example.com/r");
    expect(logged).toContain("html");
    expect(logged).toContain("jina");
    vi.unstubAllGlobals();
    vi.doUnmock("@/lib/ai");
    err.mockRestore();
  });

  it("meldet bei 200 und KI-Fehler den Code ai_extraction_failed, nicht fetch_failed", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.resetModules();
    vi.doMock("@/lib/ai", () => ({
      extractRecipesWithAI: vi.fn().mockRejectedValue(new Error("AI response was not readable JSON")),
    }));
    const page = `<html><body>${"Rezepttext ".repeat(30)}</body></html>`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(page, { status: 200 })));
    const { scrapeRecipesFromUrl: scrape } = await import("@/lib/recipe-scraper");
    await expect(scrape("https://example.com/r")).rejects.toMatchObject({ code: "ai_extraction_failed" });
    expect(JSON.stringify(err.mock.calls)).toContain("https://example.com/r");
    vi.unstubAllGlobals();
    vi.doUnmock("@/lib/ai");
    err.mockRestore();
  });

  it("meldet bei 403 und leerer KI-Antwort ohne Exception ebenfalls den KI-Fehler", async () => {
    vi.resetModules();
    vi.doMock("@/lib/ai", () => ({ extractRecipesWithAI: vi.fn().mockResolvedValue([]) }));
    const page = `<html><body>${"Rezepttext ".repeat(30)}</body></html>`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(page, { status: 403 })));
    const { scrapeRecipesFromUrl: scrape } = await import("@/lib/recipe-scraper");
    await expect(scrape("https://example.com/r")).rejects.toThrow(/KI konnte das Rezept nicht auslesen/);
    vi.unstubAllGlobals();
    vi.doUnmock("@/lib/ai");
  });

  it("behält bei 403 ohne KI-Aufruf die Blockiert-Meldung", async () => {
    vi.resetModules();
    vi.doMock("@/lib/ai", () => ({ extractRecipesWithAI: vi.fn().mockResolvedValue([]) }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x", { status: 403 })));
    const { scrapeRecipesFromUrl: scrape } = await import("@/lib/recipe-scraper");
    await expect(scrape("https://example.com/r")).rejects.toThrow(/blockiert/);
    vi.unstubAllGlobals();
    vi.doUnmock("@/lib/ai");
  });
});


describe("Komponenten mit unklarer Menge (#417)", () => {
  it("erkennt die Abschnitte wie bisher und gibt den Mengentext mit", () => {
    const [recipe] = extractRecipesFromHtml(`<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Kuchen",
      recipeIngredient: ["Für den Teig:", "1.000 g Mehl", "½ TL Salz", "Für den Guss:", "ca. 100 ml Milch"],
      recipeInstructions: ["Backen."],
    })}</script>`);
    expect(recipe.components?.map((c) => [c.name, c.ingredients.map((i) => [i.name, i.amount])])).toEqual([
      ["Teig", [["Mehl", "1.000"], ["Salz", 0.5]]],
      ["Guss", [["Milch", "ca. 100"]]],
    ]);
  });
});
