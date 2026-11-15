import { prisma } from "./prisma";
import { allowAiEnrichment } from "./ai-budget";
import { mergeListItems } from "./shopping-merge";
import { isUnit, toUnitOrFallback, type Unit } from "./units";
import { DEFAULT_CATEGORY } from "./categories";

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

export type ValidUnit = Unit;
export const isValidUnit = isUnit;

export type RawItem = {
  name: string;
  amount: number;
  unit: string;
  // null: keine Kategorie von der KI, die gespeicherte bleibt stehen (#195)
  category: string | null;
};

type UnitFamily = "weight" | "volume" | "discrete";

function getFamily(unit: ValidUnit): UnitFamily {
  if (unit === "g" || unit === "kg") return "weight";
  if (unit === "ml" || unit === "l") return "volume";
  return "discrete";
}

function toBase(amount: number, unit: ValidUnit): number {
  if (unit === "kg") return amount * 1000;
  if (unit === "l") return amount * 1000;
  return amount;
}

function fromBase(
  amount: number,
  family: UnitFamily,
  discreteUnit: ValidUnit
): { amount: number; unit: ValidUnit } {
  if (family === "weight") {
    return amount >= 1000
      ? { amount: amount / 1000, unit: "kg" }
      : { amount, unit: "g" };
  }
  if (family === "volume") {
    return amount >= 1000
      ? { amount: amount / 1000, unit: "l" }
      : { amount, unit: "ml" };
  }
  return { amount, unit: discreteUnit };
}

export function convertAndAggregate(
  items: RawItem[]
): Array<{ name: string; amount: number; unit: ValidUnit; category: string | null }> {
  type Entry = {
    baseAmount: number;
    family: UnitFamily;
    discreteUnit: ValidUnit;
    category: string | null;
    name: string;
  };
  const map = new Map<string, Entry>();

  for (const item of items) {
    const unit: ValidUnit = toUnitOrFallback(item.unit, "convertAndAggregate");
    const family = getFamily(unit);
    // Weight and volume group by family (enables cross-unit merging);
    // discrete groups by specific unit so el and tl stay separate.
    const key =
      family === "discrete"
        ? `${item.name}::${unit}`
        : `${item.name}::${family}`;
    const base = toBase(item.amount, unit);
    const existing = map.get(key);
    if (existing) {
      existing.baseAmount += base;
      existing.category ??= item.category;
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
    const { amount, unit } = fromBase(baseAmount, family, discreteUnit);
    return { name, amount, unit, category };
  });
}

// Re-runs AI category assignment over every ingredient on a list — including manual
// and scanned items, which are created with the fallback category and would
// otherwise never get a proper category. Only writes categories that actually changed.
export async function recategorizeListItems(
  listId: string,
  familyId: string,
  language: string
): Promise<number> {
  // Dynamic import: ai.ts instantiates Anthropic at module scope which conflicts with jsdom unit tests.
  const { categorizeIngredients } = await import("./ai");

  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId },
    select: { ingredient: { select: { id: true, name: true, category: true } } },
  });

  const ingredientsByName = new Map(items.map((i) => [i.ingredient.name, i.ingredient]));
  if (ingredientsByName.size === 0) return 0;
  if (!(await allowAiEnrichment(familyId, `Kategorien fuer Liste ${listId}`))) return 0;

  const categorized = await categorizeIngredients([...ingredientsByName.keys()], language);

  let updated = 0;
  for (const { name, category } of categorized) {
    const ingredient = ingredientsByName.get(name);
    if (!ingredient || ingredient.category === category) continue;
    await prisma.ingredient.update({
      where: { id: ingredient.id },
      data: { category },
    });
    updated++;
  }
  return updated;
}

export type GeneratedItem = {
  ingredientId: string;
  amount: number;
  unit: ValidUnit;
};

/**
 * Builds the Wochenplan rows for a date range without writing them to a list.
 * Creates missing ingredients on the way. Throws when the AI call or the
 * database fails; no list has been touched by then (#194).
 */
export async function buildListItems(
  familyId: string,
  startDate: Date,
  endDate: Date,
  language: string,
  listLabel: string
): Promise<GeneratedItem[]> {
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

  if (meals.length === 0) return [];

  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / Math.max(meal.recipe.servings, 1)),
      unit: ri.unit as string,
    }))
  );

  if (rawIngredients.length === 0) return [];

  // Phase 1: AI normalizes names and assigns categories (no math)
  const uniqueNames = [...new Set(rawIngredients.map((i) => i.name))];
  // Over budget: keep the raw names, no category from the AI.
  const normalized = (await allowAiEnrichment(familyId, `Zutatennamen fuer ${listLabel}`))
    ? await normalizeIngredientNames(uniqueNames, language)
    : [];
  const normMap = new Map(normalized.map((n) => [n.original, n]));

  // Phase 2: deterministic unit conversion and aggregation
  const rawItems: RawItem[] = rawIngredients.map((ri) => {
    const norm = normMap.get(ri.name);
    return {
      name: norm?.canonical ?? ri.name,
      amount: ri.amount,
      unit: ri.unit,
      category: norm?.category ?? null,
    };
  });

  const aggregated = convertAndAggregate(rawItems);

  const ingredientIds = new Map<string, string>();
  for (const item of aggregated) {
    // Ingredient is shared by all families. Only a category the AI actually
    // assigned may replace the stored one; without it (over budget, unreadable
    // answer) the fallback is used for new ingredients only (#195).
    const ingredient = await prisma.ingredient.upsert({
      where: { name: item.name },
      update: item.category ? { category: item.category } : {},
      create: { name: item.name, category: item.category ?? DEFAULT_CATEGORY },
    });
    ingredientIds.set(item.name, ingredient.id);
  }

  return aggregated.map((item) => ({
    ingredientId: ingredientIds.get(item.name)!,
    amount: item.amount,
    unit: item.unit,
  }));
}

/** Appends freshly built Wochenplan rows to an existing list. */
export async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  const items = await buildListItems(familyId, startDate, endDate, language, `Liste ${listId}`);
  if (items.length === 0) return;

  await prisma.shoppingItem.createMany({
    data: items.map((item) => ({
      shoppingListId: listId,
      ingredientId: item.ingredientId,
      amount: item.amount,
      unit: item.unit,
      isManual: false,
    })),
  });
}

// Refreshes of the same list run one after another. Two at once would both
// collect the same old rows and both add new ones — the list doubled again
// (#152, e.g. tapping + three times in the calendar). In-process only: this
// holds as long as the app runs as a single instance on Railway.
const listRefreshes = new Map<string, Promise<unknown>>();

function oneAtATime<T>(listId: string, work: () => Promise<T>): Promise<T> {
  const previous = listRefreshes.get(listId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(work);
  listRefreshes.set(listId, next);
  void next.catch(() => {}).finally(() => {
    if (listRefreshes.get(listId) === next) listRefreshes.delete(listId);
  });
  return next;
}

/**
 * Brings an existing list up to date with the meal plan: regenerates the
 * Wochenplan rows, then drops the old ones. Hand-added items stay, and what
 * was added by hand onto a generated row (manualAmount) is carried over.
 * Used by the list's refresh (↻) and the calendar's auto-refresh (#152) —
 * generateItemsForList alone only appends and would double every row.
 * Throws when generation fails; the old rows are then left untouched.
 */
export function regenerateListItems(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  return oneAtATime(listId, () => regenerate(familyId, listId, startDate, endDate, language));
}

async function regenerate(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  const oldItems = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, isManual: false },
    include: { ingredient: { select: { name: true } } },
  });
  const oldItemIds = oldItems.map((i) => i.id);
  const manualExtras = oldItems
    .filter((i) => !i.checked && Number(i.manualAmount) > 0)
    .map((i) => ({
      ingredientId: i.ingredientId,
      name: i.ingredient.name,
      unit: i.unit,
      amount: Number(i.manualAmount),
    }));

  await generateItemsForList(familyId, listId, startDate, endDate, language);

  // Generation succeeded — delete the old items (new ones have different IDs)
  if (oldItemIds.length > 0) {
    await prisma.shoppingItem.deleteMany({ where: { id: { in: oldItemIds } } });
  }

  // One row per ingredient and unit: hand-added rows (app or agent) and
  // singular/plural variants are folded into the regenerated Wochenplan rows.
  await mergeListItems(listId, manualExtras);
}
