import { NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await requireAdmin();
  if (!user) return unauthorized();

  const users = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, createdAt: true, familyId: true },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json(users);
}
