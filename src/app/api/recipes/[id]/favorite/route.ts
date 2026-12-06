import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!recipe) {
    return apiError("not_found", 404);
  }

  await prisma.userFavorite.upsert({
    where: { userId_recipeId: { userId: user.id, recipeId: id } },
    update: {},
    create: { userId: user.id, recipeId: id },
  });

  return NextResponse.json({ favorited: true });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!recipe) {
    return apiError("not_found", 404);
  }

  await prisma.userFavorite.deleteMany({
    where: { userId: user.id, recipeId: id },
  });

  return NextResponse.json({ favorited: false });
}
