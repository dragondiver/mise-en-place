import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { berlinDateString } from "@/lib/kd-today";

const EXCLUDE_WINDOW_DAYS = 14;

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // Exclude every recipe with a meal plan entry from the last 14 days on:
  // recently cooked and anything already planned (including the future).
  // MealPlan.date is a @db.Date stored as UTC midnight of the calendar day
  // (see /api/calendar), so "today" is the Berlin calendar day as such a date.
  const cutoff = new Date(berlinDateString());
  cutoff.setUTCDate(cutoff.getUTCDate() - EXCLUDE_WINDOW_DAYS);
  const recentMeals = await prisma.mealPlan.findMany({
    where: { familyId: user.familyId, date: { gte: cutoff } },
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
