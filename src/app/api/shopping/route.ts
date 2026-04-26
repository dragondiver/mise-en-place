import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { generateShoppingListSchema } from "@/lib/validators";
import { aggregateShoppingIngredients } from "@/lib/ai";

const VALID_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
type ValidUnit = typeof VALID_UNITS[number];
const isValidUnit = (u: string): u is ValidUnit => (VALID_UNITS as readonly string[]).includes(u);

async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
) {
  // Make endDate inclusive of the full day
  const endOfDay = new Date(endDate);
  endOfDay.setUTCHours(23, 59, 59, 999);

  // Get all meals in date range
  const meals = await prisma.mealPlan.findMany({
    where: {
      familyId,
      date: { gte: startDate, lte: endOfDay },
    },
    include: {
      recipe: {
        include: {
          ingredients: { include: { ingredient: true } },
        },
      },
    },
  });

  if (meals.length === 0) return;

  // Collect raw ingredients with recipe names for AI context
  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / Math.max(meal.recipe.servings, 1)),
      unit: ri.unit as string,
      recipeName: meal.recipe.title,
    }))
  );

  if (rawIngredients.length === 0) return;

  // AI aggregation
  const aggregated = await aggregateShoppingIngredients(rawIngredients, language);

  // Filter valid units and create items
  const validItems = aggregated.filter((item) => isValidUnit(item.unit));

  for (const item of validItems) {
    // Find or create ingredient
    const ingredient = await prisma.ingredient.upsert({
      where: { name: item.name },
      update: { category: item.category },
      create: { name: item.name, category: item.category },
    });

    await prisma.shoppingItem.create({
      data: {
        shoppingListId: listId,
        ingredientId: ingredient.id,
        amount: item.amount,
        unit: item.unit as ValidUnit,
        isManual: false,
      },
    });
  }
}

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

  const result = lists.map((list) => ({
    id: list.id,
    name: list.name,
    startDate: list.startDate,
    endDate: list.endDate,
    items: list.items.map((item) => ({
      id: item.id,
      amount: String(item.amount),
      unit: item.unit,
      checked: item.checked,
      isDynamic: !item.isManual,
      ingredient: {
        id: item.ingredient.id,
        name: item.ingredient.name,
        category: item.ingredient.category,
      },
    })),
  }));

  return NextResponse.json(result);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = generateShoppingListSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);

  // Create list
  const list = await prisma.shoppingList.create({
    data: {
      name: parsed.data.name,
      startDate,
      endDate,
      familyId: user.familyId,
    },
  });

  // Generate AI-aggregated items
  await generateItemsForList(
    user.familyId,
    list.id,
    startDate,
    endDate,
    body.language || "de"
  );

  return NextResponse.json(list, { status: 201 });
}

// Refresh an existing list — re-run AI aggregation
export async function PATCH(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("Missing id");

  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return badRequest("List not found");

  const body = await request.json().catch(() => ({})) as { language?: string };

  // Collect old non-manual item IDs before regeneration
  const oldItemIds = (await prisma.shoppingItem.findMany({
    where: { shoppingListId: id, isManual: false },
    select: { id: true },
  })).map((i) => i.id);

  // Generate new items (creates new rows)
  try {
    await generateItemsForList(
      user.familyId, id, list.startDate, list.endDate, body.language || "de"
    );
  } catch (e) {
    console.error("[shopping] refresh AI failed:", e);
    return NextResponse.json({ error: "AI aggregation failed" }, { status: 502 });
  }

  // AI succeeded — delete the old items (new ones have different IDs)
  if (oldItemIds.length > 0) {
    await prisma.shoppingItem.deleteMany({
      where: { id: { in: oldItemIds } },
    });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("Missing id");

  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return badRequest("List not found");

  await prisma.shoppingItem.deleteMany({ where: { shoppingListId: id } });
  await prisma.shoppingList.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
