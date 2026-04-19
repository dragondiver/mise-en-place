import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // Get recently used recipe IDs (last 2 weeks of meal plans)
  const recentMeals = await prisma.mealPlan.findMany({
    where: { familyId: user.familyId },
    orderBy: { date: "desc" },
    take: 14,
    select: { recipeId: true },
  });
  const recentRecipeIds = [...new Set(recentMeals.map((m: { recipeId: string }) => m.recipeId))];

  const suggestions = await prisma.recipe.findMany({
    where: {
      familyId: user.familyId,
      ...(recentRecipeIds.length > 0 && {
        id: { notIn: recentRecipeIds },
      }),
    },
    include: {
      tags: { include: { tag: true } },
      favorites: { where: { userId: user.id } },
    },
    take: 5,
    orderBy: { updatedAt: "asc" },
  });

  return NextResponse.json(suggestions);
}
