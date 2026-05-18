import { auth } from "./auth";
import { NextResponse } from "next/server";

export async function requireAuth() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const { id, email, name, familyId, locale, role } = session.user;
  if (!id || !email) return null;

  return { id, email, name: name ?? "", familyId: familyId ?? "", locale: locale ?? "de", role: role ?? "user" };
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
