import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorized, badRequest } from "@/lib/auth-helpers";
import { scrapeRecipesFromUrl } from "@/lib/recipe-scraper";
import { checkRateLimit } from "@/lib/rate-limit";
import { isPublicUrl } from "@/lib/url-safety";
import { z } from "zod";

const schema = z.object({ url: z.string().url() });

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  // max 5 requests per minute (scraping + Jina fallback + AI extraction is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_preview", 60_000, 5))) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return badRequest("url must be a valid URL");

  if (!(await isPublicUrl(parsed.data.url))) return badRequest("url must be a public HTTP/HTTPS URL");

  try {
    const { recipes, via } = await scrapeRecipesFromUrl(parsed.data.url, user.locale || "de");
    return NextResponse.json({ recipes, via });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Fetch failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
