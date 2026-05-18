export type ScrapedRecipe = {
  title: string;
  description?: string;
  servings?: number;
  prepTime?: number;
  cookTime?: number;
  instructions: string[];
  ingredients: Array<{ name: string; amount?: number; unit?: string }>;
  imageUrl?: string;
};

export type ScrapeResult = {
  recipes: ScrapedRecipe[];
  via: "direct" | "jina";
};

const UNIT_MAP: Record<string, string> = {
  g: "g", gram: "g", gramm: "g",
  kg: "kg", kilogramm: "kg",
  ml: "ml", milliliter: "ml",
  l: "l", liter: "l",
  el: "el", essl: "el", esslöffel: "el", tablespoon: "el", tbsp: "el",
  tl: "tl", teelöffel: "tl", teaspoon: "tl", tsp: "tl",
  stück: "stueck", stk: "stueck", piece: "stueck", pieces: "stueck",
  prise: "prise", pinch: "prise",
  bund: "bund", bunch: "bund",
  dose: "dose", can: "dose",
  packung: "packung", pack: "packung", package: "packung",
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
    const unitRaw = m[2]?.replace(/\.$/, "").toLowerCase();
    const unit = unitRaw ? UNIT_MAP[unitRaw] : undefined;
    const name = decodeHtmlEntities(m[3].trim());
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

  return {
    title: decodeHtmlEntities(String(r.name ?? "").trim()),
    description: r.description ? decodeHtmlEntities(String(r.description).trim()) : undefined,
    servings,
    prepTime: parseDuration(r.prepTime),
    cookTime: parseDuration(r.cookTime),
    instructions,
    ingredients: (r.recipeIngredient ?? []).map((s: string) => parseIngredient(s)),
    imageUrl,
  };
}

export function extractRecipesFromHtml(html: string): ScrapedRecipe[] {
  const recipes: ScrapedRecipe[] = [];
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = JSON.parse(match[1]) as Record<string, any>;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const items: Record<string, any>[] = data["@graph"]
        ? (data["@graph"] as Record<string, any>[])
        : [data];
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

export async function scrapeRecipesFromUrl(url: string): Promise<ScrapeResult> {
  const t0 = Date.now();
  const log = (msg: string) => console.log(`[import] +${Date.now() - t0}ms ${msg}`);

  log(`START url=${url}`);

  const fetchStart = Date.now();
  const res = await fetch(url, {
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
  log(`direct fetch done — status=${res.status} (${Date.now() - fetchStart}ms)`);

  const textStart = Date.now();
  const html = await res.text().catch(() => "");
  log(`res.text() done — ${html.length} chars (${Date.now() - textStart}ms)`);

  const ogImage = extractOgImage(html);

  if (!res.ok) {
    const fromLd = extractRecipesFromHtml(html);
    if (fromLd.length > 0) {
      injectOgImage(fromLd, ogImage);
      log(`DONE via ld+json (non-ok response) — ${fromLd.length} recipes`);
      return { recipes: fromLd, via: "direct" };
    }
    if (res.status >= 400 && res.status < 500 && html.length > 100) {
      log(`trying AI extraction (4xx, html available)`);
      const aiStart = Date.now();
      const { extractRecipesWithAI } = await import("@/lib/ai");
      const fromAI = await extractRecipesWithAI(html).catch(() => []);
      log(`AI extraction done — ${fromAI.length} recipes (${Date.now() - aiStart}ms)`);
      if (fromAI.length > 0) {
        injectOgImage(fromAI, ogImage);
        log(`DONE via AI (direct html)`);
        return { recipes: fromAI, via: "direct" };
      }
    }
    // Jina-Fallback: letzter Versuch
    try {
      log(`trying Jina fallback`);
      const jinaStart = Date.now();
      const jinaRes = await fetch(`https://r.jina.ai/${encodeURIComponent(url)}`, {
        headers: { "Accept": "text/markdown", "X-No-Cache": "true" },
        signal: AbortSignal.timeout(15_000),
      });
      log(`Jina fetch done — status=${jinaRes.status} (${Date.now() - jinaStart}ms)`);
      if (jinaRes.ok) {
        const markdown = await jinaRes.text();
        log(`Jina text done — ${markdown.length} chars`);
        const { extractRecipesWithAI } = await import("@/lib/ai");
        const jinaAiStart = Date.now();
        const fromJina = await extractRecipesWithAI(markdown).catch(() => []);
        log(`Jina AI extraction done — ${fromJina.length} recipes (${Date.now() - jinaAiStart}ms)`);
        if (fromJina.length > 0) {
          const jinaImage = extractImageFromMarkdown(markdown);
          injectOgImage(fromJina, jinaImage);
          log(`DONE via Jina+AI`);
          return { recipes: fromJina, via: "jina" };
        }
      }
    } catch { /* Jina-Fehler ignorieren */ }
    const hint = res.status >= 400 && res.status < 500
      ? `Diese Website blockiert automatischen Zugriff (HTTP ${res.status}). Versuche eine andere Rezeptseite.`
      : `HTTP ${res.status}`;
    throw new Error(hint);
  }

  const fromLd = extractRecipesFromHtml(html);
  const hasUsableInstructions = fromLd.some((r) => r.instructions.length > 0);
  if (fromLd.length > 0 && hasUsableInstructions) {
    injectOgImage(fromLd, ogImage);
    log(`DONE via ld+json — ${fromLd.length} recipes`);
    return { recipes: fromLd, via: "direct" };
  }

  log(`no usable ld+json (found=${fromLd.length}, hasInstructions=${hasUsableInstructions}), trying AI`);
  const { extractRecipesWithAI } = await import("@/lib/ai");
  const aiStart = Date.now();
  const fromAI = await extractRecipesWithAI(html);
  log(`AI extraction done — ${fromAI.length} recipes (${Date.now() - aiStart}ms)`);
  injectOgImage(fromAI, ogImage);
  log(`DONE via AI (direct html)`);
  return { recipes: fromAI, via: "direct" };
}
