import { prisma } from "./prisma";

export type IngredientItem = {
  ingredientId: string;
  name: string;
  amount: number;
  unit: string;
  category: string;
};

export function aggregateIngredients(items: IngredientItem[]): IngredientItem[] {
  const map = new Map<string, IngredientItem>();
  for (const item of items) {
    const key = `${item.ingredientId}-${item.unit}`;
    const existing = map.get(key);
    if (existing) {
      existing.amount += item.amount;
    } else {
      map.set(key, { ...item });
    }
  }
  return [...map.values()];
}

const VALID_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
export type ValidUnit = typeof VALID_UNITS[number];
export const isValidUnit = (u: string): u is ValidUnit =>
  (VALID_UNITS as readonly string[]).includes(u);

export async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  // Dynamic import: ai.ts instantiates Anthropic at module scope which conflicts with jsdom unit tests.
  const { aggregateShoppingIngredients } = await import("./ai");

  const endOfDay = new Date(endDate);
  endOfDay.setUTCHours(23, 59, 59, 999);

  const meals = await prisma.mealPlan.findMany({
    where: { familyId, date: { gte: startDate, lte: endOfDay } },
    include: {
      recipe: { include: { ingredients: { include: { ingredient: true } } } },
    },
  });

  if (meals.length === 0) return;

  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / Math.max(meal.recipe.servings, 1)),
      unit: ri.unit as string,
      recipeName: meal.recipe.title,
    }))
  );

  if (rawIngredients.length === 0) return;

  const aggregated = await aggregateShoppingIngredients(rawIngredients, language);
  const validItems = aggregated.filter((item) => isValidUnit(item.unit));

  for (const item of validItems) {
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
