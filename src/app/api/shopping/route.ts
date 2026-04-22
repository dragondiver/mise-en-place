import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { generateShoppingListSchema } from "@/lib/validators";
import { aggregateIngredients, subtractPantry } from "@/lib/shopping";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const lists = await prisma.shoppingList.findMany({
    where: { familyId: user.familyId },
    include: {
      items: {
        include: { ingredient: true },
        orderBy: { ingredient: { category: "asc" } },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(lists);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = generateShoppingListSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  // Get all meals in date range (family-scoped)
  const meals = await prisma.mealPlan.findMany({
    where: {
      familyId: user.familyId,
      date: {
        gte: new Date(parsed.data.startDate),
        lte: new Date(parsed.data.endDate),
      },
    },
    include: {
      recipe: {
        include: {
          ingredients: { include: { ingredient: true } },
        },
      },
    },
  });

  // Flatten and scale ingredients by servings
  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      ingredientId: ri.ingredientId,
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / meal.recipe.servings),
      unit: ri.unit as string,
      category: ri.ingredient.category,
    }))
  );

  const aggregated = aggregateIngredients(rawIngredients);

  const pantry = await prisma.pantryItem.findMany({
    where: { familyId: user.familyId },
    select: { ingredientId: true },
  });
  const finalItems = subtractPantry(aggregated, pantry);

  // Validate unit values before creating — filter out any unexpected unit values
  const VALID_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
  type ValidUnit = typeof VALID_UNITS[number];
  const isValidUnit = (u: string): u is ValidUnit => (VALID_UNITS as readonly string[]).includes(u);

  const validItems = finalItems.filter((item) => isValidUnit(item.unit));

  const droppedCount = finalItems.length - validItems.length;
  if (droppedCount > 0) {
    console.warn(`Shopping list generation: ${droppedCount} item(s) had unknown unit values and were skipped`);
  }

  const list = await prisma.shoppingList.create({
    data: {
      name: parsed.data.name,
      startDate: new Date(parsed.data.startDate),
      endDate: new Date(parsed.data.endDate),
      familyId: user.familyId,
      items: {
        create: validItems.map((item) => ({
          amount: item.amount,
          unit: item.unit as ValidUnit,
          ingredientId: item.ingredientId,
        })),
      },
    },
    include: {
      items: { include: { ingredient: true } },
    },
  });

  return NextResponse.json(list, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("Missing id");

  // Verify the list belongs to this family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return badRequest("List not found");

  // Delete items first, then the list
  await prisma.shoppingItem.deleteMany({ where: { shoppingListId: id } });
  await prisma.shoppingList.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
