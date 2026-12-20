import { NextRequest, NextResponse, after } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { createMealPlanSchema, updateMealPlanSchema, MEAL_SERVINGS_MAX } from "@/lib/validators";
import { regenerateListItems } from "@/lib/shopping";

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
        await regenerateListItems(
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

  if (!startDate || !endDate) return apiError("invalid_date", 400);
  if (!DATE_REGEX.test(startDate) || !DATE_REGEX.test(endDate)) return apiError("invalid_date", 400);
  if (isNaN(Date.parse(startDate)) || isNaN(Date.parse(endDate))) return apiError("invalid_date", 400);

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
    orderBy: [{ date: "asc" }, { mealType: "asc" }, { createdAt: "asc" }],
  });

  return NextResponse.json(meals);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = createMealPlanSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  // Verify the recipe belongs to the family
  const recipe = await prisma.recipe.findFirst({
    where: { id: parsed.data.recipeId, familyId: user.familyId },
  });
  if (!recipe) return apiError("not_found", 400);

  const mealDate = new Date(parsed.data.date);
  // Rezepte erlauben bis 100 Portionen, der Kalender nur bis MEAL_SERVINGS_MAX.
  const servings = Math.min(parsed.data.servings ?? recipe.servings, MEAL_SERVINGS_MAX);

  // Eine Mahlzeit kann mehrere Rezepte haben (Vorspeise, Hauptgang, Nachtisch).
  // Dasselbe Rezept ein zweites Mal ändert nur die Portionen.
  const meal = await prisma.mealPlan.upsert({
    where: {
      familyId_date_mealType_recipeId: {
        familyId: user.familyId,
        date: mealDate,
        mealType: parsed.data.mealType,
        recipeId: parsed.data.recipeId,
      },
    },
    update: {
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

/** Changes how many servings a planned meal is cooked for (#150). */
export async function PATCH(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = updateMealPlanSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const meal = await prisma.mealPlan.findFirst({
    where: { id: parsed.data.id, familyId: user.familyId },
    select: { date: true },
  });
  if (!meal) return apiError("not_found", 400);

  await prisma.mealPlan.update({
    where: { id: parsed.data.id },
    data: { servings: parsed.data.servings },
  });

  scheduleListRefresh(user, meal.date);

  return NextResponse.json({ ok: true, servings: parsed.data.servings });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return apiError("invalid_input", 400);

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
