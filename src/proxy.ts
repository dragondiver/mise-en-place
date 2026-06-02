import { getToken } from "@auth/core/jwt";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { NextRequest, NextResponse } from "next/server";

const intlMiddleware = createIntlMiddleware(routing);

const publicPaths = ["/login", "/register"];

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

  // Allow NextAuth API routes, health check, and agent endpoints through without middleware processing
  // (agent endpoints use their own Bearer token auth)
  if (
    pathname.startsWith("/api/auth") ||
    pathname === "/api/health" ||
    pathname.startsWith("/api/agent/")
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
      // Preserve locale in redirect
      const locale = pathname.match(/^\/(de|en)/)?.[1] ?? "de";
      const loginUrl = new URL(`/${locale}/login`, request.url);
      return NextResponse.redirect(loginUrl);
    }
  }

  return intlMiddleware(request);
}

export const config = {
  matcher: ["/((?!_next|favicon.ico|api/auth|.*\\..*).*)"],
};
