import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { createMealPlanSchema, updateMealPlanSchema } from "@/lib/validators";
import { generateItemsForList } from "@/lib/shopping";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Regenerates the family's most recent shopping list after the response if
 * it covers `mealDate`. Runs via `after()` rather than a detached promise so
 * the work is tied to the request (and tests can wait for it, see #96).
 */
function scheduleListRefresh(
  user: { familyId: string; locale?: string | null },
  mealDate: Date
): void {
  after(async () => {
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
  });
}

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

  scheduleListRefresh(user, mealDate);

  return NextResponse.json(meal, { status: 201 });
}

/**
 * Changes how many servings a planned meal is cooked for (#150). Deliberately
 * no list refresh: the auto-refresh only appends rows, so an existing list is
 * brought up to date with the shopping list's own refresh (↻) as before.
 */
export async function PATCH(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json().catch(() => null);
  const parsed = updateMealPlanSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const { count } = await prisma.mealPlan.updateMany({
    where: { id: parsed.data.id, familyId: user.familyId },
    data: { servings: parsed.data.servings },
  });
  if (count === 0) return badRequest("Meal not found");

  return NextResponse.json({ ok: true, servings: parsed.data.servings });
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

  if (meal) scheduleListRefresh(user, meal.date);

  return NextResponse.json({ ok: true });
}
