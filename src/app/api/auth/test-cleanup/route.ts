import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isTestAuthAllowed } from "@/lib/test-auth";

export async function DELETE(req: NextRequest) {
  if (!isTestAuthAllowed()) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  const email = req.nextUrl.searchParams.get("email");
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, familyId: true },
  });

  if (!user) return NextResponse.json({ ok: true, skipped: true });

  try {
    const familyId = user.familyId;

    if (familyId) {
      const recipes = await prisma.recipe.findMany({ where: { familyId }, select: { id: true } });
      const recipeIds = recipes.map((r) => r.id);
      if (recipeIds.length > 0) {
        await prisma.recipeTag.deleteMany({ where: { recipeId: { in: recipeIds } } });
        await prisma.recipeIngredient.deleteMany({ where: { recipeId: { in: recipeIds } } });
        // Note: Ingredient rows (shared global catalog, keyed by name @unique) are intentionally
        // NOT deleted here — they may be shared with real family data.
        await prisma.userFavorite.deleteMany({ where: { recipeId: { in: recipeIds } } });
        // MealPlan has required recipeId FK — delete recipe-bound meal plans first, then recipes,
        // then mop up any remaining family meal plans (should be none, safety net)
        await prisma.mealPlan.deleteMany({ where: { recipeId: { in: recipeIds } } });
        await prisma.recipe.deleteMany({ where: { familyId } });
      }
      await prisma.shoppingList.deleteMany({ where: { familyId } });
      await prisma.mealPlan.deleteMany({ where: { familyId } });
      await prisma.invitation.deleteMany({ where: { familyId } });
    }

    await prisma.account.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });

    if (familyId) {
      const remaining = await prisma.user.count({ where: { familyId } });
      if (remaining === 0) await prisma.family.delete({ where: { id: familyId } });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return NextResponse.json({ error: `Cleanup failed: ${message}` }, { status: 500 });
  }
}
