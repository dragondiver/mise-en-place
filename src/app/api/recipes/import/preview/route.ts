import { NextRequest, NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import { requireAuth, unauthorized, badRequest } from "@/lib/auth-helpers";
import { scrapeRecipesFromUrl } from "@/lib/recipe-scraper";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

// Prevent SSRF: only allow public HTTP/HTTPS URLs; block loopback, private,
// link-local, and cloud metadata ranges. This also resolves the hostname and
// checks the resolved addresses, so a domain that merely *points at* an
// internal IP is rejected too — not just literal IP hosts. A TOCTOU/DNS-rebind
// (the name resolves to a different address by the time recipe-scraper's own
// fetch() runs) is a known residual gap; closing it fully would mean fetching
// via the resolved IP directly with a fixed Host header, which is a bigger
// change than this fix covers.
function isBlockedIpv4(a: number, b: number): boolean {
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isBlockedIpv6(addr: string): boolean {
  const a = addr.toLowerCase();
  return (
    a === "::" || a === "::1" || a.startsWith("::1") ||
    a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80") ||
    a.startsWith("::ffff:")
  );
}

async function isPublicUrl(raw: string): Promise<boolean> {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;

  const host = url.hostname.toLowerCase();

  // Reject IPv6 literals directly in the URL
  if (/^\[/.test(host)) {
    const addr = host.slice(1, -1);
    if (isBlockedIpv6(addr)) return false;
  } else {
    // Reject literal IPv4 addresses directly in the URL
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const [, a, b] = ipv4.map(Number);
      if (isBlockedIpv4(a, b)) return false;
    }
  }

  if (host === "localhost") return false;

  // Resolve the hostname and check every address it points to, so a domain
  // name pointing at an internal/metadata IP is caught too.
  let resolved;
  try {
    resolved = await lookup(host, { all: true, verbatim: true });
  } catch {
    return false;
  }
  if (resolved.length === 0) return false;
  for (const { address, family } of resolved) {
    if (family === 4) {
      const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(address);
      if (m && isBlockedIpv4(Number(m[1]), Number(m[2]))) return false;
    } else if (isBlockedIpv6(address)) {
      return false;
    }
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

  if (!(await isPublicUrl(parsed.data.url))) return badRequest("url must be a public HTTP/HTTPS URL");

  try {
    const { recipes, via } = await scrapeRecipesFromUrl(parsed.data.url, user.locale || "de");
    return NextResponse.json({ recipes, via });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Fetch failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
