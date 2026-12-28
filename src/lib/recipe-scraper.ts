import { isPublicUrl } from "@/lib/url-safety";
import { toUnit } from "./units";
import { splitHerbCompound } from "./herb-compounds";
import { readAmount } from "./read-amount";
import { assignInstructionsToComponents, classifyComponentsForRecipes } from "@/lib/component-classification";

/** Fehler mit sprachneutralem Code für die Import-Seite; message bleibt für Logs. */
export class ScrapeError extends Error {
  constructor(
    public code: "site_blocked" | "ai_extraction_failed" | "fetch_failed",
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ScrapeError";
  }
}

/**
 * As read from a page: `amount` is a text where it has no single meaning (#417).
 * The recipe types below say number, which holds once the preview's
 * `markUnnamed` has read them; it turns a text into a row to fill in.
 */
export type ScrapedIngredient = { name: string; amount?: number | string; unit?: string };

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

const NAMED_FRACTIONS: Record<string, string> = { frac12: "½", frac14: "¼", frac34: "¾" };

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&(frac12|frac14|frac34);/g, (_, name: string) => NAMED_FRACTIONS[name])
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (entity, code: string) => {
      const point = Number(/^x/i.test(code) ? `0${code}` : code);
      return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    });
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

// One amount as recipe sites write it. What it means is decided by readAmount.
const FRACTION_SIGN = "[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]";
const ONE_AMOUNT = [
  String.raw`\d+-(?:\d+/\d+|${FRACTION_SIGN})`, // 1-1/2, the US spelling of 1½
  String.raw`\d+\s+\d+\s*/\s*\d+`, // 1 1/2
  String.raw`\d+\s*/\s*\d+`, // 1/2
  String.raw`(?:\d+\s*)?${FRACTION_SIGN}`, // ½, 1½
  String.raw`[1-9]\d{0,2}(?: \d{3})+(?!\d)(?:[.,]\d+)?`, // 1 000
  String.raw`\d+(?:[.,]\d+)*`, // 200, 0,5, 1.000
].join("|");
// "ca.", amount, upper end of a range, "x" as in "2 x Eier", unit word, name
const INGREDIENT = new RegExp(
  String.raw`^((?:(?:ca\.?|circa|etwa|ungefähr)\s*)?)(${ONE_AMOUNT})((?:\s*[-–—]\s*|\s+bis\s+)(${ONE_AMOUNT}))?` +
    String.raw`(?:\s*[x×](?=\s+\D))?\s*([a-zA-ZäöüÄÖÜ]+\.?)?\s+(.+)$`,
  "i"
);

/** readAmount, and "1-1/2" as one and a half: a whole number with a proper fraction. */
function readScraped(text: string): number | undefined {
  const mixed = /^(\d+)-(.+)$/.exec(text);
  if (!mixed) return readAmount(text);
  const part = readAmount(mixed[2]);
  return part !== undefined && part < 1 ? Number(mixed[1]) + part : undefined;
}

/** "24/7 Gewürz": an improper fraction at the start is part of the name. */
function isImproperFraction(text: string): boolean {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
  return m !== null && Number(m[1]) >= Number(m[2]);
}

export function parseIngredient(text: string): ScrapedIngredient {
  const cleaned = decodeHtmlEntities(text)
    .replace(/(?<=\d)\u2044(?=\d)/g, "/")
    .replace(/\s+/g, " ")
    .trim();
  const m = cleaned.match(INGREDIENT);
  if (m && !isImproperFraction(m[2])) {
    const [, about, low, high = "", upper, word, tail] = m;
    // For ranges like "5-6", take the lower bound. Where the number is a guess
    // ("ca. 200"), can be read two ways ("1.000") or the range runs downwards,
    // the text goes on as it is and the preview asks.
    const from = readScraped(low);
    const to = upper === undefined ? undefined : readScraped(upper);
    const unclear = about !== "" || (from !== undefined && to !== undefined && to < from);
    const amount = (unclear ? undefined : from) ?? `${about}${low}${high}`;
    // "stem ginger" is a product, not a stem of ginger (#425).
    const product = word?.toLowerCase() === "stem" && /^ginger\b/i.test(tail);
    const unit = word && !product ? toUnit(word) : undefined;
    // A word we have no unit for ("Glas", "Scheibe") stays in the name
    // instead of being dropped: "1 Glas Kapern" → 1 × "Glas Kapern".
    const name = decodeHtmlEntities((word && !unit ? `${word} ${tail}` : tail).trim());
    // "8 Thymianzweige" carries its unit inside the name (#425).
    if (name) return { name, amount, unit, ...(unit ? {} : splitHerbCompound(name)) };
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

  const ingredients = (r.recipeIngredient ?? []).map((s: string) => parseIngredient(s)) as ScrapedRecipe["ingredients"];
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
      await classifyComponentsForRecipes(fromLd);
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
        await classifyComponentsForRecipes(fromAI);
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
          await classifyComponentsForRecipes(fromJina);
          return { recipes: fromJina, via: "jina" };
        }
        aiFailed = true;
      }
    } catch (err) {
      console.error("[recipe-scraper] Jina fallback failed", { url, error: String(err) });
    }
    if (aiFailed) {
      throw new ScrapeError("ai_extraction_failed", `Die KI konnte das Rezept nicht auslesen (HTTP ${res.status}). Versuche es später noch einmal.`);
    }
    if (res.status >= 400 && res.status < 500) {
      throw new ScrapeError("site_blocked", `Diese Website blockiert automatischen Zugriff (HTTP ${res.status}). Versuche eine andere Rezeptseite.`);
    }
    throw new ScrapeError("fetch_failed", `HTTP ${res.status}`);
  }

  const fromLd = extractRecipesFromHtml(html);
  const hasUsableInstructions = fromLd.some((r) => r.instructions.length > 0);
  if (fromLd.length > 0 && hasUsableInstructions) {
    injectOgImage(fromLd, ogImage);
    await classifyComponentsForRecipes(fromLd);
    return { recipes: fromLd, via: "direct" };
  }

  const { extractRecipesWithAI } = await import("@/lib/ai");
  const fromAI = await extractRecipesWithAI(html, targetLanguage).catch((err) => {
    console.error("[recipe-scraper] AI extraction failed", { url, source: "html", error: String(err) });
    throw new ScrapeError("ai_extraction_failed", `Die KI konnte das Rezept nicht auslesen: ${String(err)}`, { cause: err });
  });
  injectOgImage(fromAI, ogImage);
  await classifyComponentsForRecipes(fromAI);
  return { recipes: fromAI, via: "direct" };
}
