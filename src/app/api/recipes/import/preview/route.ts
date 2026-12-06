import { NextRequest, NextResponse } from "next/server";
import { importError } from "@/lib/import-errors";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { scrapeRecipesFromUrl, ScrapeError } from "@/lib/recipe-scraper";
import { checkRateLimit } from "@/lib/rate-limit";
import { isPublicUrl } from "@/lib/url-safety";
import { z } from "zod";

const schema = z.object({ url: z.string().url() });

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  // max 5 requests per minute (scraping + Jina fallback + AI extraction is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_preview", 60_000, 5))) {
    return importError("rate_limited", 429);
  }

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return importError("invalid_url", 400);

  if (!(await isPublicUrl(parsed.data.url))) return importError("url_not_public", 400);

  try {
    const { recipes, via } = await scrapeRecipesFromUrl(parsed.data.url, user.locale || "de");
    return NextResponse.json({ recipes, via });
  } catch (err) {
    console.error("[import/preview] failed:", err);
    return importError(err instanceof ScrapeError ? err.code : "fetch_failed", 502);
  }
}
