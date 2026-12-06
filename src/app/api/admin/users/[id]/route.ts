import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { USER_DELETE_BLOCKER_SELECT, userDeleteBlockers } from "@/lib/admin-users";
import { apiError } from "@/lib/api-errors";

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return unauthorized();

  const { id } = await params;

  if (id === admin.id) {
    return apiError("cannot_delete_self", 400);
  }

  const existing = await prisma.user.findUnique({
    where: { id },
    select: { _count: { select: USER_DELETE_BLOCKER_SELECT } },
  });
  if (existing && !userDeleteBlockers(existing._count).deletable) {
    return apiError("user_has_content", 409);
  }

  try {
    await prisma.user.delete({ where: { id } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      // Unbekannte ID: nichts zu löschen, Ergebnis ist das gewünschte.
      if (err.code === "P2025") return new NextResponse(null, { status: 204 });
      if (err.code === "P2003") {
        return apiError("user_has_content", 409);
      }
    }
    console.error("Admin: Nutzer löschen fehlgeschlagen", err);
    return apiError("user_delete_failed", 500);
  }
  return new NextResponse(null, { status: 204 });
}
