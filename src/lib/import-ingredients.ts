import { convertAndAggregate } from "./ingredient-aggregate";
import { toUnitOrFallback, type Unit } from "./units";
import { DEFAULT_CATEGORY } from "./categories";

type ImportIngredient = { name: string; amount?: number | null; unit?: string | null };

/**
 * Unit for an imported ingredient. No unit at all means "stueck" (a bare
 * "2 Eier"); a unit we do not know goes through `toUnitOrFallback`, which
 * logs a warning instead of switching silently.
 */
export function importUnit(unit: string | null | undefined): Unit {
  if (!unit?.trim()) return "stueck";
  return toUnitOrFallback(unit, "recipe-import");
}

/**
 * Ingredients of several recipes merged into one list for "Als Menü
 * importieren": the same name (ignoring case) in the same unit family is
 * added up (200 g + 100 g Mehl = 300 g), not dropped.
 */
export function mergeImportIngredients(lists: ImportIngredient[][]) {
  const firstSpelling = new Map<string, string>();
  const raw = lists.flat().map((i) => {
    const key = i.name.trim().toLowerCase();
    if (!firstSpelling.has(key)) firstSpelling.set(key, i.name.trim());
    return {
      name: firstSpelling.get(key)!,
      amount: i.amount ?? 1,
      unit: importUnit(i.unit),
      category: DEFAULT_CATEGORY as string | null,
    };
  });
  return convertAndAggregate(raw).map((i) => ({ ...i, category: DEFAULT_CATEGORY }));
}
