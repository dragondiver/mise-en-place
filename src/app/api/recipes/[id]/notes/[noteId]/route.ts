import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; noteId: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id, noteId } = await params;

  const note = await prisma.recipeNote.findFirst({
    where: { id: noteId, recipeId: id, recipe: { familyId: user.familyId } },
  });
  if (!note) return apiError("not_found", 404);
  if (note.userId !== user.id) return apiError("forbidden", 403);

  await prisma.recipeNote.delete({ where: { id: noteId } });
  return NextResponse.json({ ok: true });
}
