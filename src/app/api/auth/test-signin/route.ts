import { NextRequest, NextResponse } from "next/server";
import { encode } from "@auth/core/jwt";
import { prisma } from "@/lib/prisma";
import { isTestAuthAllowed } from "@/lib/test-auth";

export async function GET(req: NextRequest) {
  if (!isTestAuthAllowed()) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  const email = req.nextUrl.searchParams.get("email") ?? "e2e@test.example";

  let user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, familyId: true, locale: true },
  });

  if (!user) {
    const suffix = email.split("@")[0];
    const family = await prisma.family.create({
      data: { name: `E2E Familie ${suffix}` },
    });
    user = await prisma.user.create({
      data: { email, name: "E2E Tester", familyId: family.id },
      select: { id: true, name: true, email: true, familyId: true, locale: true },
    });
  }

  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET not set");

  const cookieName = new URL(req.url).protocol === "https:"
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";

  const token = await encode({
    token: {
      sub: user.id,
      name: user.name,
      email: user.email,
      familyId: user.familyId,
      locale: user.locale ?? "de",
    },
    secret,
    salt: cookieName,
    maxAge: 60 * 60,
  });

  const redirectUrl = new URL("/de", req.url);
  const response = NextResponse.redirect(redirectUrl);
  response.cookies.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60,
  });
  return response;
}
