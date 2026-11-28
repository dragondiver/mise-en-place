import { NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { USER_DELETE_BLOCKER_SELECT, userDeleteBlockers } from "@/lib/admin-users";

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
      _count: { select: { favorites: true, recipeNotes: true, ...USER_DELETE_BLOCKER_SELECT } },
    },
    orderBy: { createdAt: "asc" },
  });
  const users = rows.map(({ _count, ...u }) => ({
    ...u,
    favoriteCount: _count.favorites,
    noteCount: _count.recipeNotes,
    ...userDeleteBlockers(_count),
  }));
  return NextResponse.json(users);
}
