import { getToken } from "@auth/core/jwt";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { NextRequest, NextResponse } from "next/server";

const intlMiddleware = createIntlMiddleware(routing);

const publicPaths = ["/login", "/register", "/demo"];

async function getSession(request: NextRequest): Promise<boolean> {
  // Use protocol-aware cookie name to match auth.js behavior
  const secureCookie = request.nextUrl.protocol === "https:";
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return false;
  const token = await getToken({ req: request, secureCookie, secret }).catch(() => null);
  return !!token;
}

export default async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow NextAuth API routes, health check, agent endpoints, and the share
  // entry point through without auth. /api/share only validates a URL and
  // redirects to the import page, so it must be reachable while signed out
  // (e.g. opened from the iOS share Shortcut in a fresh Safari session).
  // (agent endpoints use their own Bearer token auth)
  // /api/mcp und die oeffentlichen OAuth-Endpunkte bringen ihre eigene
  // Authentifizierung mit: der MCP-Endpunkt prueft den Bearer-Token selbst,
  // und /register, /token, /revoke werden von claude.ai aufgerufen, nicht
  // von einem angemeldeten Browser. Nur /api/oauth/authorize bleibt hinter
  // dem Session-Gate — dort entscheidet ein eingeloggter Mensch.
  if (
    pathname.startsWith("/api/auth") ||
    pathname === "/api/health" ||
    pathname === "/api/share" ||
    pathname.startsWith("/api/agent/") ||
    pathname === "/api/mcp" ||
    pathname === "/api/oauth/register" ||
    pathname === "/api/oauth/token" ||
    pathname === "/api/oauth/revoke" ||
    pathname.startsWith("/api/oauth/metadata/")
  ) {
    return NextResponse.next();
  }

  // API routes: check auth but don't apply intl locale rewriting
  if (pathname.startsWith("/api/")) {
    const isAuthenticated = await getSession(request);
    if (!isAuthenticated) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.next();
  }

  // Strip locale prefix to check public paths
  const pathWithoutLocale = pathname.replace(/^\/(de|en)/, "") || "/";

  const isPublic = publicPaths.some(
    (p) => pathWithoutLocale === p || pathWithoutLocale.startsWith(p + "/")
  );

  if (!isPublic) {
    const isAuthenticated = await getSession(request);
    if (!isAuthenticated) {
      // Preserve locale and the original destination so login can return here
      // (e.g. a shared recipe URL on /recipes/import survives the sign-in).
      // Build the origin from forwarded headers so we never redirect to the
      // proxy's internal host (e.g. localhost:8080 on Railway).
      const locale = pathname.match(/^\/(de|en)/)?.[1] ?? "de";
      const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || request.nextUrl.protocol.replace(":", "");
      const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host") || request.nextUrl.host;
      const loginUrl = new URL(`/${locale}/login`, `${proto}://${host}`);
      loginUrl.searchParams.set("callbackUrl", `${pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  return intlMiddleware(request);
}

export const config = {
  matcher: ["/((?!_next|favicon.ico|api/auth|.*\\..*).*)"],
};
