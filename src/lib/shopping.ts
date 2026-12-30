import { prisma } from "./prisma";
import { allowAiEnrichment } from "./ai-budget";
import { mergeListItems } from "./shopping-merge";
import { aggregateMapped, applyMapping, identityMapping, type ListRow, type Mapping } from "./shopping-names";
import { boughtForRecipes, subtractBought, type NeedIn, type RecipeAmounts } from "./shopping-bought";
import { resolveMappings } from "./ingredient-mapping";
export { convertAndAggregate, type RawItem } from "./ingredient-aggregate";
import { type Unit } from "./units";
import { DEFAULT_CATEGORY } from "./categories";
import { INGREDIENT_ORDER } from "./ingredient-order";
import { isSameIngredientName } from "./ingredient-match";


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
  name: string;
  amount: number;
  unit: Unit;
  /** Set for a bunch that only stands for sprigs or stems (#425). Not stored. */
  fromSprigs?: true;
};

export type OpenItem = GeneratedItem & { recipeAmounts: RecipeAmounts };

/**
 * Drops the bunch for sprigs where the list already has one added by hand
 * (#425). `handEntries` are open entries under their shopping names.
 */
export function withoutCoveredSprigs(
  items: GeneratedItem[],
  handEntries: { name: string; amount: number; unit: string }[]
): GeneratedItem[] {
  const bunches = handEntries.filter((e) => e.unit === "bund" && e.amount > 0);
  return items.filter((i) => !i.fromSprigs || !bunches.some((b) => isSameIngredientName(b.name, i.name)));
}

/**
 * Builds the Wochenplan rows for a date range without writing them to a list.
 * Creates missing ingredients on the way. Throws when the AI call or the
 * database fails; no list has been touched by then (#194).
 *
 * `planSpan` widens the days read from the plan beyond the list itself, so that
 * `needIn` can also answer for days before and after it (bought items).
 */
export async function buildListItems(
  familyId: string,
  startDate: Date,
  endDate: Date,
  language: string,
  listLabel: string,
  planSpan?: { from: Date; to: Date }
): Promise<{ items: GeneratedItem[]; recipeIds: string[]; needIn: NeedIn }> {
  return buildListItemsWithMappings(familyId, startDate, endDate, language, listLabel, [], planSpan);
}

/**
 * Wie buildListItems, löst aber im selben Modellaufruf auch die Namen von
 * Handeinträgen auf (`handNames`) und gibt die Zuordnungen zurück, damit der
 * Aufrufer die Handzeilen umhängen kann (#370).
 */
async function buildListItemsWithMappings(
  familyId: string,
  startDate: Date,
  endDate: Date,
  language: string,
  listLabel: string,
  handNames: string[] = [],
  planSpan: { from: Date; to: Date } = { from: startDate, to: endDate }
): Promise<{ items: GeneratedItem[]; mappings: Map<string, Mapping>; recipeIds: string[]; needIn: NeedIn }> {
  const none = { items: [], mappings: new Map<string, Mapping>(), recipeIds: [], needIn: () => [] };
  const endOfDay = new Date(planSpan.to);
  endOfDay.setUTCHours(23, 59, 59, 999);

  const meals = await prisma.mealPlan.findMany({
    where: { familyId, date: { gte: planSpan.from, lte: endOfDay } },
    include: {
      recipe: { include: { ingredients: { include: { ingredient: true }, orderBy: INGREDIENT_ORDER } } },
    },
  });

  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / Math.max(meal.recipe.servings, 1)),
      unit: ri.unit as string,
      date: meal.date,
      recipeId: meal.recipeId,
    }))
  );

  if (rawIngredients.length === 0 && handNames.length === 0) return none;

  // Phase 1: Jeder Rohname hat eine gespeicherte Zuordnung zu einem Einkaufsnamen;
  // unbekannte ordnet das Modell einmal zu (no math). Ohne Antwort gilt der Rohname.
  const mappings = await resolveMappings(
    familyId,
    [...new Set(rawIngredients.map((i) => i.name))],
    language,
    listLabel,
    handNames
  );

  // Phase 2: deterministic conversion, aggregation and rounding
  const needIn = (from: Date, to: Date, recipeId?: string): ListRow[] =>
    aggregateMapped(
      rawIngredients
        .filter((ri) => !(ri.date < from) && !(ri.date > to) && (!recipeId || ri.recipeId === recipeId))
        .map((ri) => ({
          mapping: mappings.get(ri.name) ?? identityMapping(ri.name),
          amount: ri.amount,
          unit: ri.unit,
        }))
    );
  const aggregated = needIn(startDate, endDate);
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

  return {
    items: aggregated.map((item) => ({
      ingredientId: ingredientIds.get(item.name)!,
      name: item.name,
      amount: item.amount,
      unit: item.unit,
      ...(item.fromSprigs && { fromSprigs: item.fromSprigs }),
    })),
    mappings,
    recipeIds: [...new Set(rawIngredients.map((ri) => ri.recipeId))],
    needIn,
  };
}

async function appendItems(
  listId: string,
  items: OpenItem[],
  db: Pick<typeof prisma, "shoppingItem"> = prisma
): Promise<void> {
  if (items.length === 0) return;
  await db.shoppingItem.createMany({
    data: items.map((item) => ({
      shoppingListId: listId,
      ingredientId: item.ingredientId,
      amount: item.amount,
      unit: item.unit,
      isManual: false,
      recipeAmounts: item.recipeAmounts,
    })),
  });
}

/** Appends freshly built Wochenplan rows to an existing list. */
export async function generateItemsForList(
  familyId: string,
  listId: string,
  startDate: Date,
  endDate: Date,
  language: string
): Promise<void> {
  const { items, recipeIds, needIn } = await buildListItems(familyId, startDate, endDate, language, `Liste ${listId}`);
  await appendItems(listId, subtractBought(items, [], recipeIds, (id) => needIn(startDate, endDate, id)));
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
 * Ticked rows stay as well. What was bought for recipes is subtracted, so only
 * what the plan needs beyond it is listed again.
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
  // Erster Lesezugriff nur für die Namen, die das Modell bekommt. Offene
  // Handzeilen; abgehakte bleiben, wie sie sind.
  const handRowsBefore = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, isManual: true, checked: false },
    include: { ingredient: { select: { name: true } } },
  });

  // Ein Modellaufruf für Rezeptnamen und Handnamen (#370).
  // Handzeilen mit einer Ziffer im Namen ("2 Kisten Sprudel classic calw") tragen die
  // Menge im Namen: nicht umbenennen, nicht ans Modell.
  const keepsName = (name: string) => /\d/.test(name);
  const handNames = [...new Set(handRowsBefore.map((r) => r.ingredient.name).filter((n) => !keepsName(n)))];
  const { items, mappings, recipeIds, needIn } = await buildListItemsWithMappings(
    familyId, startDate, endDate, language, `Liste ${listId}`, handNames
  );

  // Der Modellaufruf dauert Sekunden; in der Zeit können Telefon oder MCP
  // etwas zu einer Zeile ergänzt haben (#382). Darum erst jetzt lesen, was
  // ersetzt wird, und Lesen, Anhängen und Löschen in einer Transaktion.
  // Gelöscht wird genau, was hier gelesen wurde. Handzeilen, die erst nach dem
  // Modellaufruf dazukamen, haben keine Zuordnung und bleiben, wie sie sind.
  const { handRows, manualExtras } = await prisma.$transaction(async (tx) => {
    const oldItems = await tx.shoppingItem.findMany({
      where: { shoppingListId: listId, isManual: false, checked: false },
      include: { ingredient: { select: { name: true } } },
    });
    const handRows = await tx.shoppingItem.findMany({
      where: { shoppingListId: listId, isManual: true, checked: false },
      include: { ingredient: { select: { name: true } } },
    });
    const boughtRows = await tx.shoppingItem.findMany({
      where: { shoppingListId: listId, checked: true },
      include: { ingredient: { select: { name: true } } },
    });
    const manualExtras = oldItems
      .filter((i) => Number(i.manualAmount) > 0)
      .map((i) => ({
        ingredientId: i.ingredientId,
        name: i.ingredient.name,
        unit: i.unit as string,
        amount: Number(i.manualAmount),
      }));

    const byHand = [
      // Under the shopping name they get further down.
      ...handRows.map((r) => ({
        name: (keepsName(r.ingredient.name) ? undefined : mappings.get(r.ingredient.name)?.shoppingName) ?? r.ingredient.name,
        amount: Number(r.amount),
        unit: r.unit as string,
      })),
      ...manualExtras,
      // A bunch ticked by hand as well. While it was open, the sprigs had no row
      // of their own; without this they would show up right after shopping.
      ...boughtRows.filter((r) => r.isManual).map((r) => ({
        name: r.ingredient.name, amount: Number(r.amount), unit: r.unit as string,
      })),
    ];
    const bought = boughtRows.flatMap((r) => {
      const amount = boughtForRecipes({ amount: Number(r.amount), manualAmount: Number(r.manualAmount), isManual: r.isManual });
      return amount === null
        ? []
        : [{ name: r.ingredient.name, amount, unit: r.unit as string, recipeAmounts: r.recipeAmounts as RecipeAmounts }];
    });
    const stillToBuy = subtractBought(
      withoutCoveredSprigs(items, byHand),
      bought,
      recipeIds,
      (id) => needIn(startDate, endDate, id)
    );
    await appendItems(listId, stillToBuy, tx);
    // Generation succeeded — delete the old items (new ones have different IDs).
    // Not one that was ticked off since it was read: it has been bought.
    if (oldItems.length > 0) {
      await tx.shoppingItem.deleteMany({ where: { id: { in: oldItems.map((i) => i.id) }, checked: false } });
    }
    return { handRows, manualExtras };
  });

  // Handzeilen und Handmengen unter ihren Einkaufsnamen, bevor zusammengeführt wird.
  const ingredientIdFor = async (name: string, category: string | null) =>
    (
      await prisma.ingredient.upsert({
        where: { name },
        update: category ? { category } : {},
        create: { name, category: category ?? DEFAULT_CATEGORY },
      })
    ).id;

  for (const row of handRows) {
    if (keepsName(row.ingredient.name)) continue;
    const mapping = mappings.get(row.ingredient.name);
    if (!mapping) continue;
    const mapped = applyMapping(mapping, { amount: Number(row.amount), unit: row.unit });
    // Menge und Einheit nur umrechnen, wenn die Zeile noch unter ihrem Rohnamen
    // steht (der Name ändert sich). Sonst rechnete jedes Aktualisieren die schon
    // umgerechneten Knollen noch einmal um. Salz und Pfeffer ohne Menge sind
    // bei jeder Wiederholung gleich.
    const renamed = mapped.name !== row.ingredient.name;
    const next = renamed || mapping.handling === "noAmount"
      ? mapped
      : { ...mapped, amount: Number(row.amount), unit: row.unit as string };
    if (!renamed && next.unit === row.unit && next.amount === Number(row.amount)) continue;
    await prisma.shoppingItem.update({
      where: { id: row.id },
      data: {
        ingredientId: renamed ? await ingredientIdFor(next.name, next.category) : row.ingredientId,
        amount: next.amount,
        unit: next.unit as Unit,
      },
    });
  }

  // manualExtras stammen aus Wochenplan-Zeilen und tragen schon Einkaufsnamen
  // und umgerechnete Mengen: nicht noch einmal zuordnen.
  const extras = manualExtras;

  // One row per ingredient and unit: hand-added rows (app or agent) and
  // singular/plural variants are folded into the regenerated Wochenplan rows.
  await mergeListItems(listId, extras);
}
