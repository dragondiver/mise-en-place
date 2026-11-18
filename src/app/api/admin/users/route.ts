import { NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await requireAdmin();
  if (!user) return unauthorized();

  const rows = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      familyId: true,
      // Was beim Löschen mitgeht (onDelete: Cascade); der Löschdialog nennt es.
      _count: { select: { favorites: true, recipeNotes: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const users = rows.map(({ _count, ...u }) => ({
    ...u,
    favoriteCount: _count.favorites,
    noteCount: _count.recipeNotes,
  }));
  return NextResponse.json(users);
}
