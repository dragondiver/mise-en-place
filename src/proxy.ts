import { auth } from "@/lib/auth";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { NextRequest, NextResponse } from "next/server";

const intlMiddleware = createIntlMiddleware(routing);

const publicPaths = ["/login", "/register"];

export default async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow NextAuth API routes through without middleware processing
  if (pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  // API routes: check auth but don't apply intl locale rewriting
  if (pathname.startsWith("/api/")) {
    const session = await auth();
    if (!session) {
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
    const session = await auth();
    if (!session) {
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
