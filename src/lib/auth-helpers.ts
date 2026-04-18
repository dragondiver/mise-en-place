import { auth } from "./auth";
import { NextResponse } from "next/server";

export async function requireAuth() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return session.user as {
    id: string;
    email: string;
    name: string;
    familyId: string;
    locale: string;
  };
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
