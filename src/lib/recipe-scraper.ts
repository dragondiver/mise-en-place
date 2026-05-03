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

export function parseDuration(iso?: string): number | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!m) return undefined;
  const total = parseInt(m[1] ?? "0", 10) * 60 + parseInt(m[2] ?? "0", 10);
  return total > 0 ? total : undefined;
}

export function parseIngredient(text: string): { name: string; amount?: number; unit?: string } {
  const cleaned = text.trim().replace(/\s+/g, " ");
  const m = cleaned.match(/^(\d+(?:[,.]\d+)?)\s*([a-zA-ZäöüÄÖÜ]+\.?)?\s+(.+)$/);
  if (m) {
    const amount = parseFloat(m[1].replace(",", "."));
    const unitRaw = m[2]?.replace(/\.$/, "").toLowerCase();
    const unit = unitRaw ? UNIT_MAP[unitRaw] : undefined;
    const name = m[3].trim();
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
      .map((s: unknown) => (typeof s === "string" ? s : (s as Record<string, string>).text ?? ""))
      .filter(Boolean);
  } else if (typeof raw === "string") {
    instructions = raw.split(/\n+/).map((s) => s.trim()).filter(Boolean);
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
    // Normalize protocol-relative URLs (e.g. //cdn.example.com/img.jpg)
    imageUrl = rawImage.startsWith("//") ? `https:${rawImage}` : rawImage;
    // Drop non-http URLs that would fail validation
    if (!imageUrl.startsWith("http://") && !imageUrl.startsWith("https://")) imageUrl = undefined;
  }

  return {
    title: String(r.name ?? "").trim(),
    description: r.description ? String(r.description).trim() : undefined,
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

export async function scrapeRecipesFromUrl(url: string): Promise<ScrapedRecipe[]> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "de-DE,de;q=0.9,en;q=0.8",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const html = await res.text().catch(() => "");
  if (!res.ok) {
    // Try JSON-LD even on non-ok (some sites return content with 4xx)
    const fromLd = extractRecipesFromHtml(html);
    if (fromLd.length > 0) return fromLd;
    // For bot-blocker responses (402/403/429), try AI on whatever content came back
    if ([402, 403, 429].includes(res.status) && html.length > 500) {
      const { extractRecipesWithAI } = await import("@/lib/ai");
      const fromAI = await extractRecipesWithAI(html).catch(() => []);
      if (fromAI.length > 0) return fromAI;
    }
    const hint = [402, 403, 429].includes(res.status)
      ? `Diese Website blockiert automatischen Zugriff (HTTP ${res.status}). Versuche eine andere Rezeptseite.`
      : `HTTP ${res.status}`;
    throw new Error(hint);
  }

  const fromLd = extractRecipesFromHtml(html);
  if (fromLd.length > 0) return fromLd;

  // Fallback: AI extraction
  const { extractRecipesWithAI } = await import("@/lib/ai");
  return extractRecipesWithAI(html);
}
