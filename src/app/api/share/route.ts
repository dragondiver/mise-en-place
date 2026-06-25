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
  const url = searchParams.get("url") ?? searchParams.get("text") ?? "";
  const origin = publicOrigin(req);

  const isValidUrl = url.startsWith("http://") || url.startsWith("https://");
  if (!isValidUrl) {
    return NextResponse.redirect(new URL("/de/recipes", origin));
  }

  const target = new URL("/de/recipes/import", origin);
  target.searchParams.set("url", url);
  return NextResponse.redirect(target);
}
