import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorized, badRequest } from "@/lib/auth-helpers";
import { scrapeRecipesFromUrl } from "@/lib/recipe-scraper";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

// Prevent SSRF: only allow public HTTP/HTTPS URLs; block loopback, private,
// link-local, and cloud metadata ranges.
function isPublicUrl(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;

  const host = url.hostname.toLowerCase();

  // IPv6 loopback / special
  if (host === "[::1]" || host === "::1") return false;
  if (/^\[/.test(host)) {
    const addr = host.slice(1, -1).toLowerCase();
    if (addr === "::" || addr.startsWith("::1") || addr.startsWith("fc") ||
        addr.startsWith("fd") || addr.startsWith("fe80") || addr.startsWith("::ffff:")) {
      return false;
    }
  }

  // Reject localhost by name
  if (host === "localhost") return false;

  // Reject private/reserved IPv4 ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) return false;
  }

  return true;
}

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

  if (!isPublicUrl(parsed.data.url)) return badRequest("url must be a public HTTP/HTTPS URL");

  try {
    const { recipes, via } = await scrapeRecipesFromUrl(parsed.data.url, user.locale || "de");
    return NextResponse.json({ recipes, via });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Fetch failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
