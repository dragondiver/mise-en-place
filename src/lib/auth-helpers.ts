import { auth } from "./auth";
import { prisma } from "./prisma";
import { NextResponse } from "next/server";

export async function requireAuth() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, name: true, familyId: true, locale: true, role: true },
  });
  if (!dbUser) return null;

  return dbUser as {
    id: string;
    email: string;
    name: string;
    familyId: string;
    locale: string;
    role: string;
  };
}

export async function requireAdmin() {
  const user = await requireAuth();
  if (!user || user.role !== "admin") return null;
  return user;
}

export async function requireFamily() {
  const user = await requireAuth();
  if (!user || !user.familyId) return null;
  return user;
}

export function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}
