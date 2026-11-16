import { isPublicUrl } from "@/lib/url-safety";
import { toUnit } from "./units";

export type ScrapedComponent = {
  name: string;
  ingredients: Array<{ name: string; amount?: number; unit?: string }>;
  instructions: string[];
};

export type ScrapedRecipe = {
  title: string;
  description?: string;
  servings?: number;
  prepTime?: number;
  cookTime?: number;
  instructions: string[];
  ingredients: Array<{ name: string; amount?: number; unit?: string }>;
  components?: ScrapedComponent[];
  imageUrl?: string;
};

export type ScrapeResult = {
  recipes: ScrapedRecipe[];
  via: "direct" | "jina";
};

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export function extractOgImage(html: string): string | undefined {
  const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
             ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const url = m?.[1]?.trim();
  return url?.startsWith("http") ? url : undefined;
}

export function parseDuration(iso?: string): number | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!m) return undefined;
  const total = parseInt(m[1] ?? "0", 10) * 60 + parseInt(m[2] ?? "0", 10);
  return total > 0 ? total : undefined;
}

export function parseIngredient(text: string): { name: string; amount?: number; unit?: string } {
  const cleaned = decodeHtmlEntities(text.trim().replace(/\s+/g, " "));
  // Match: optional amount (single number or range like 5-6), optional unit, name
  const m = cleaned.match(/^(\d+(?:[,.]\d+)?(?:-\d+(?:[,.]\d+)?)?)\s*([a-zA-ZäöüÄÖÜ]+\.?)?\s+(.+)$/);
  if (m) {
    // For ranges like "5-6", take the lower bound
    const amountStr = m[1].split("-")[0].replace(",", ".");
    const amount = parseFloat(amountStr);
    const unit = m[2] ? toUnit(m[2]) : undefined;
    // A word we have no unit for ("Glas", "Scheibe") stays in the name
    // instead of being dropped: "1 Glas Kapern" → 1 × "Glas Kapern".
    const rest = m[2] && !unit ? `${m[2]} ${m[3]}` : m[3];
    const name = decodeHtmlEntities(rest.trim());
    if (!isNaN(amount) && name) return { name, amount, unit };
  }
  return { name: cleaned };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRecipe(r: Record<string, any>): ScrapedRecipe {
  let instructions: string[] = [];
  const raw = r.recipeInstructions;
  if (Array.isArray(raw)) {
    instructions = raw
      .map((s: unknown) => {
        const text = typeof s === "string" ? s : (s as Record<string, string>).text ?? "";
        return decodeHtmlEntities(text.trim());
      })
      .filter(Boolean);
  } else if (typeof raw === "string") {
    instructions = raw.split(/\n+/).map((s) => decodeHtmlEntities(s.trim())).filter(Boolean);
  }

  let servings: number | undefined;
  const y = r.recipeYield;
  if (y) {
    const n = parseInt(Array.isArray(y) ? y[0] : String(y), 10);
    if (!isNaN(n)) servings = n;
  }

  let imageUrl: string | undefined;
  const rawImage =
    typeof r.image === "string" ? r.image :
    Array.isArray(r.image) && typeof r.image[0] === "string" ? r.image[0] :
    r.image?.url ? String(r.image.url) : undefined;
  if (rawImage) {
    imageUrl = rawImage.startsWith("//") ? `https:${rawImage}` : rawImage;
    if (!imageUrl.startsWith("http://") && !imageUrl.startsWith("https://")) imageUrl = undefined;
  }

  const ingredients = (r.recipeIngredient ?? []).map((s: string) => parseIngredient(s));
  const components = detectComponentsInIngredients(ingredients);
  if (components) {
    assignInstructionsToComponents(instructions, components);
  }

  return {
    title: decodeHtmlEntities(String(r.name ?? "").trim()),
    description: r.description ? decodeHtmlEntities(String(r.description).trim()) : undefined,
    servings,
    prepTime: parseDuration(r.prepTime),
    cookTime: parseDuration(r.cookTime),
    instructions,
    ingredients,
    components: components ?? undefined,
    imageUrl,
  };
}

// Detect section headers in ingredient names (e.g. "Für die Marinade:", "Taboulé:").
// Returns the clean section name, or null if not a header.
function detectSectionHeader(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 60) return null;

  // "Für die Marinade", "Für das Taboulé", "Für den Salat" (with optional ":")
  const m = trimmed.match(/^für\s+(?:die|das|den|de[rn])\s+(.+?):?$/i);
  if (m) return m[1].trim();

  // Bare label with colon: "Marinade:", "Quinoa-Taboulé:"
  if (trimmed.endsWith(":") && !/\d/.test(trimmed)) {
    const label = trimmed.slice(0, -1).trim();
    if (label.length > 0 && label.length < 50) return label;
  }

  return null;
}

// Split a flat ingredient list into components based on section headers.
// Returns null if fewer than 2 sections are found.
function detectComponentsInIngredients(
  ingredients: ScrapedRecipe["ingredients"]
): ScrapedComponent[] | null {
  const sections: ScrapedComponent[] = [];
  let current: ScrapedComponent | null = null;

  for (const ing of ingredients) {
    const header = ing.amount === undefined && ing.unit === undefined
      ? detectSectionHeader(ing.name)
      : null;

    if (header) {
      current = { name: header, ingredients: [], instructions: [] };
      sections.push(current);
    } else if (current) {
      current.ingredients.push(ing);
    }
  }

  // Require at least 2 sections, each with at least one ingredient
  if (sections.length >= 2 && sections.every((s) => s.ingredients.length > 0)) {
    return sections;
  }
  return null;
}

// Try to match instructions to components by looking for the component name
// in the first words of each step. Falls back to leaving instructions empty
// per-component (the caller still shows the flat instruction list as fallback).
function assignInstructionsToComponents(
  instructions: string[],
  components: ScrapedComponent[]
): void {
  let currentIdx = -1;
  for (const step of instructions) {
    const lower = step.toLowerCase();
    // Find which component this step most likely belongs to
    const matchedIdx = components.findIndex((c) =>
      c.name.toLowerCase().split(/[\s-]+/).some((word) => word.length > 3 && lower.includes(word))
    );
    if (matchedIdx !== -1) currentIdx = matchedIdx;
    if (currentIdx !== -1) components[currentIdx].instructions.push(step);
  }
}

export function extractRecipesFromHtml(html: string): ScrapedRecipe[] {
  const recipes: ScrapedRecipe[] = [];
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      /* eslint-disable @typescript-eslint/no-explicit-any -- untyped external JSON-LD */
      const data = JSON.parse(match[1]) as Record<string, any>;
      const items: Record<string, any>[] = data["@graph"]
        ? (data["@graph"] as Record<string, any>[])
        : [data];
      /* eslint-enable @typescript-eslint/no-explicit-any */
      for (const item of items) {
        const type = item["@type"];
        if ((type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"))) && item.name) {
          recipes.push(mapRecipe(item));
        }
      }
    } catch { /* skip malformed blocks */ }
  }

  return recipes;
}

// Heuristic: title suggests the recipe has multiple components (e.g. "X mit Y", "X & Y")
function titleSuggestsMultipleComponents(title: string): boolean {
  const lower = title.toLowerCase();
  return /\s+mit\s+\S+\s+\S+/.test(lower) || / & |\s\+\s| und /.test(lower);
}

// For each recipe in the list, if no components were detected from the LD+JSON
// structure but the title and ingredient count suggest multiple components,
// ask Claude to split the flat ingredient list. Mutates recipes in place.
async function classifyComponentsIfNeeded(recipes: ScrapedRecipe[]): Promise<void> {
  const candidates = recipes
    .map((r, i) => ({ recipe: r, index: i }))
    .filter(
      ({ recipe }) =>
        !recipe.components &&
        recipe.ingredients.length >= 6 &&
        titleSuggestsMultipleComponents(recipe.title)
    );

  if (candidates.length === 0) return;

  const { classifyComponentsWithAI } = await import("@/lib/ai");

  await Promise.all(
    candidates.map(async ({ recipe }) => {
      try {
        const classified = await classifyComponentsWithAI(
          recipe.title,
          recipe.ingredients,
          recipe.instructions
        );
        if (!classified) return;

        const components: ScrapedComponent[] = classified.map((c) => ({
          name: c.name,
          ingredients: c.ingredientIndices
            .map((idx) => recipe.ingredients[idx])
            .filter((ing): ing is NonNullable<typeof ing> => ing !== undefined),
          instructions: [],
        }));
        assignInstructionsToComponents(recipe.instructions, components);
        recipe.components = components;
      } catch (err) {
        console.error("[recipe-scraper] AI component classification failed:", err);
      }
    })
  );
}

function injectOgImage(recipes: ScrapedRecipe[], ogImage: string | undefined): void {
  if (!ogImage) return;
  for (const recipe of recipes) {
    if (!recipe.imageUrl) recipe.imageUrl = ogImage;
  }
}

function extractImageFromMarkdown(markdown: string): string | undefined {
  const m = markdown.match(/!\[.*?\]\((https:\/\/[^)]+)\)/);
  return m?.[1];
}

// A plain fetch() follows redirects transparently, so a URL that passes the
// caller's isPublicUrl() check could still 302 to an internal address (cloud
// metadata, localhost, RFC1918) and have that response scraped and returned
// to the user. Following redirects manually and re-validating every hop
// closes that gap.
async function fetchPublicUrl(url: string, init: RequestInit, maxRedirects = 5): Promise<Response> {
  let current = url;
  for (let hop = 0; ; hop++) {
    if (!(await isPublicUrl(current))) {
      throw new Error(`Blocked non-public redirect target: ${current}`);
    }
    const res = await fetch(current, { ...init, redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop >= maxRedirects) throw new Error("Too many redirects");
      current = new URL(location, current).toString();
      continue;
    }
    return res;
  }
}

export async function scrapeRecipesFromUrl(url: string, targetLanguage: string = "de"): Promise<ScrapeResult> {
  const res = await fetchPublicUrl(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7",
      "Accept-Encoding": "gzip, deflate, br",
      "Upgrade-Insecure-Requests": "1",
      "Cache-Control": "max-age=0",
      "Sec-Fetch-Site": "none",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-User": "?1",
      "Sec-Fetch-Dest": "document",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const html = await res.text().catch(() => "");
  const ogImage = extractOgImage(html);

  if (!res.ok) {
    let aiFailed = false;
    const fromLd = extractRecipesFromHtml(html);
    if (fromLd.length > 0) {
      injectOgImage(fromLd, ogImage);
      await classifyComponentsIfNeeded(fromLd);
      return { recipes: fromLd, via: "direct" };
    }
    if (res.status >= 400 && res.status < 500 && html.length > 100) {
      const { extractRecipesWithAI } = await import("@/lib/ai");
      const fromAI = await extractRecipesWithAI(html, targetLanguage).catch((err) => {
        aiFailed = true;
        console.error("[recipe-scraper] AI extraction failed", { url, source: "html", status: res.status, error: String(err) });
        return [];
      });
      if (fromAI.length > 0) {
        injectOgImage(fromAI, ogImage);
        await classifyComponentsIfNeeded(fromAI);
        return { recipes: fromAI, via: "direct" };
      }
      // Leere Antwort ohne Exception (z.B. Refusal): die KI lief, die Seite ist nicht schuld.
      aiFailed = true;
    }
    // Jina-Fallback: letzter Versuch
    try {
      const jinaRes = await fetch(`https://r.jina.ai/${encodeURIComponent(url)}`, {
        headers: { "Accept": "text/markdown", "X-No-Cache": "true" },
        signal: AbortSignal.timeout(15_000),
      });
      if (jinaRes.ok) {
        const markdown = await jinaRes.text();
        const { extractRecipesWithAI } = await import("@/lib/ai");
        const fromJina = await extractRecipesWithAI(markdown, targetLanguage).catch((err) => {
          aiFailed = true;
          console.error("[recipe-scraper] AI extraction failed", { url, source: "jina", error: String(err) });
          return [];
        });
        if (fromJina.length > 0) {
          const jinaImage = extractImageFromMarkdown(markdown);
          injectOgImage(fromJina, jinaImage);
          await classifyComponentsIfNeeded(fromJina);
          return { recipes: fromJina, via: "jina" };
        }
        aiFailed = true;
      }
    } catch (err) {
      console.error("[recipe-scraper] Jina fallback failed", { url, error: String(err) });
    }
    const hint = aiFailed
      ? `Die KI konnte das Rezept nicht auslesen (HTTP ${res.status}). Versuche es später noch einmal.`
      : res.status >= 400 && res.status < 500
      ? `Diese Website blockiert automatischen Zugriff (HTTP ${res.status}). Versuche eine andere Rezeptseite.`
      : `HTTP ${res.status}`;
    throw new Error(hint);
  }

  const fromLd = extractRecipesFromHtml(html);
  const hasUsableInstructions = fromLd.some((r) => r.instructions.length > 0);
  if (fromLd.length > 0 && hasUsableInstructions) {
    injectOgImage(fromLd, ogImage);
    await classifyComponentsIfNeeded(fromLd);
    return { recipes: fromLd, via: "direct" };
  }

  const { extractRecipesWithAI } = await import("@/lib/ai");
  const fromAI = await extractRecipesWithAI(html, targetLanguage).catch((err) => {
    console.error("[recipe-scraper] AI extraction failed", { url, source: "html", error: String(err) });
    throw err;
  });
  injectOgImage(fromAI, ogImage);
  await classifyComponentsIfNeeded(fromAI);
  return { recipes: fromAI, via: "direct" };
}
