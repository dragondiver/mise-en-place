import { prisma } from "./prisma";
import { ValidUnit, isValidUnit, getUnitFamily, toBaseUnit, fromBaseUnit } from "./units";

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

export type RawItem = {
  name: string;
  amount: number;
  unit: string;
  category: string;
};

export function convertAndAggregate(
  items: RawItem[]
): Array<{ name: string; amount: number; unit: ValidUnit; category: string }> {
  type Entry = {
    baseAmount: number;
    family: ReturnType<typeof getUnitFamily>;
    discreteUnit: ValidUnit;
    category: string;
    name: string;
  };
  const map = new Map<string, Entry>();

  for (const item of items) {
    const unit: ValidUnit = isValidUnit(item.unit) ? item.unit : "stueck";
    const family = getUnitFamily(unit);
    // Weight and volume group by family (enables cross-unit merging);
    // discrete groups by specific unit so el and tl stay separate.
    const key =
      family === "discrete"
        ? `${item.name}::${unit}`
        : `${item.name}::${family}`;
    const base = toBaseUnit(item.amount, unit);
    const existing = map.get(key);
    if (existing) {
      existing.baseAmount += base;
    } else {
      map.set(key, {
        baseAmount: base,
        family,
        discreteUnit: unit,
        category: item.category,
        name: item.name,
      });
    }
  }

  return [...map.values()].map(({ baseAmount, family, discreteUnit, category, name }) => {
    const { amount, unit } = fromBaseUnit(baseAmount, family, discreteUnit);
    return { name, amount, unit, category };
  });
}

export async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  // Dynamic import: ai.ts instantiates Anthropic at module scope which conflicts with jsdom unit tests.
  const { normalizeIngredientNames } = await import("./ai");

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
    }))
  );

  if (rawIngredients.length === 0) return;

  // Phase 1: AI normalizes names and assigns categories (no math)
  const uniqueNames = [...new Set(rawIngredients.map((i) => i.name))];
  const normalized = await normalizeIngredientNames(uniqueNames, language);
  const normMap = new Map(normalized.map((n) => [n.original, n]));

  // Phase 2: deterministic unit conversion and aggregation
  const rawItems: RawItem[] = rawIngredients.map((ri) => {
    const norm = normMap.get(ri.name);
    return {
      name: norm?.canonical ?? ri.name,
      amount: ri.amount,
      unit: ri.unit,
      category: norm?.category ?? "Sonstiges",
    };
  });

  const aggregated = convertAndAggregate(rawItems);

  await prisma.ingredient.createMany({
    data: aggregated.map((item) => ({ name: item.name, category: item.category })),
    skipDuplicates: true,
  });

  const ingredientRows = await prisma.ingredient.findMany({
    where: { name: { in: aggregated.map((i) => i.name) } },
    select: { id: true, name: true },
  });
  const ingredientIds = new Map(ingredientRows.map((r) => [r.name, r.id]));

  await prisma.shoppingItem.createMany({
    data: aggregated.map((item) => ({
      shoppingListId: listId,
      ingredientId: ingredientIds.get(item.name)!,
      amount: item.amount,
      unit: item.unit,
      isManual: false,
    })),
  });
}
