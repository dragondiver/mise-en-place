import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { createMealPlanSchema } from "@/lib/validators";
import { generateItemsForList } from "@/lib/shopping";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const startDate = searchParams.get("start");
  const endDate = searchParams.get("end");

  if (!startDate || !endDate) return badRequest("start and end dates required");
  if (!DATE_REGEX.test(startDate) || !DATE_REGEX.test(endDate)) return badRequest("Invalid date format");
  if (isNaN(Date.parse(startDate)) || isNaN(Date.parse(endDate))) return badRequest("Invalid date");

  const meals = await prisma.mealPlan.findMany({
    where: {
      familyId: user.familyId,
      date: {
        gte: new Date(startDate),
        lte: new Date(endDate),
      },
    },
    include: {
      recipe: {
        select: { id: true, title: true, imageUrl: true },
      },
    },
    orderBy: [{ date: "asc" }, { mealType: "asc" }],
  });

  return NextResponse.json(meals);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = createMealPlanSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  // Verify the recipe belongs to the family
  const recipe = await prisma.recipe.findFirst({
    where: { id: parsed.data.recipeId, familyId: user.familyId },
  });
  if (!recipe) return badRequest("Recipe not found");

  const mealDate = new Date(parsed.data.date);
  const servings = parsed.data.servings ?? recipe.servings;

  const meal = await prisma.mealPlan.upsert({
    where: {
      familyId_date_mealType: {
        familyId: user.familyId,
        date: mealDate,
        mealType: parsed.data.mealType,
      },
    },
    update: {
      recipeId: parsed.data.recipeId,
      servings,
    },
    create: {
      date: mealDate,
      mealType: parsed.data.mealType,
      recipeId: parsed.data.recipeId,
      servings,
      userId: user.id,
      familyId: user.familyId,
    },
    include: {
      recipe: { select: { id: true, title: true, imageUrl: true } },
    },
  });

  // Fire-and-forget auto-refresh of the active shopping list
  void (async () => {
    try {
      const list = await prisma.shoppingList.findFirst({
        where: { familyId: user.familyId },
        orderBy: { createdAt: "desc" },
      });
      if (list && mealDate >= list.startDate && mealDate <= list.endDate) {
        await generateItemsForList(
          user.familyId,
          list.id,
          list.startDate,
          list.endDate,
          user.locale ?? "de"
        );
      }
    } catch (err) {
      console.error("Shopping list auto-refresh failed:", err);
    }
  })();

  return NextResponse.json(meal, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");

  // Fetch the meal date before deleting so we can check list range
  const meal = await prisma.mealPlan.findFirst({
    where: { id, familyId: user.familyId },
    select: { date: true },
  });

  await prisma.mealPlan.deleteMany({
    where: { id, familyId: user.familyId },
  });

  // Fire-and-forget auto-refresh of the active shopping list
  if (meal) {
    const mealDate = meal.date;
    void (async () => {
      try {
        const list = await prisma.shoppingList.findFirst({
          where: { familyId: user.familyId },
          orderBy: { createdAt: "desc" },
        });
        if (list && mealDate >= list.startDate && mealDate <= list.endDate) {
          await generateItemsForList(
            user.familyId,
            list.id,
            list.startDate,
            list.endDate,
            user.locale ?? "de"
          );
        }
      } catch (err) {
        console.error("Shopping list auto-refresh failed:", err);
      }
    })();
  }

  return NextResponse.json({ ok: true });
}
