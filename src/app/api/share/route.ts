import { NextRequest, NextResponse } from "next/server";

// Behind Railway's reverse proxy, req.url / req.nextUrl resolve to the internal
// bind address (e.g. localhost:8080), so building redirects from them sends the
// browser to an unreachable host. Reconstruct the public origin from the
// X-Forwarded-* headers the proxy sets, falling back to the Host header.
function publicOrigin(req: NextRequest): string {
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.nextUrl.protocol.replace(":", "");
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    req.nextUrl.host;
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const url = searchParams.get("url") ?? "";
  const text = searchParams.get("text") ?? "";
  const origin = publicOrigin(req);

  // A shared web link → scrape it. The iOS Shortcut passes whatever is shared
  // as ?url=, so the value may actually be plain text (e.g. a recipe shared
  // from the Claude app, which shares text, not a URL). Detect that and route
  // it to the text importer instead.
  const isValidUrl = (s: string) => s.startsWith("http://") || s.startsWith("https://");

  if (isValidUrl(url)) {
    const target = new URL("/de/recipes/import", origin);
    target.searchParams.set("url", url);
    return NextResponse.redirect(target);
  }

  // Otherwise treat any shared content as recipe text for AI extraction.
  // Cap the length before it goes into the redirect URL: an oversized query
  // string can blow past Next/Railway header limits, and the AI extractor
  // ignores anything past ~12000 chars anyway.
  const shared = (text || url).slice(0, 12000);
  if (shared.trim().length >= 20) {
    const target = new URL("/de/recipes/import", origin);
    target.searchParams.set("text", shared);
    return NextResponse.redirect(target);
  }

  // Nothing usable was shared — land on the import page (which exists) rather
  // than a non-existent /de/recipes, so the user can still paste manually.
  return NextResponse.redirect(new URL("/de/recipes/import", origin));
}
