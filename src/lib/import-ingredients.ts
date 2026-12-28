import { convertAndAggregate } from "./ingredient-aggregate";
import { toUnitOrFallback, type Unit } from "./units";
import { DEFAULT_CATEGORY } from "./categories";

type ImportIngredient = { name?: string | null; amount?: number | null; unit?: string | null };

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
    // A translation can drop a name (#408); such an entry must not throw here.
    const name = (i.name ?? "").trim();
    const key = name.toLowerCase();
    if (!firstSpelling.has(key)) firstSpelling.set(key, name);
    return {
      name: firstSpelling.get(key)!,
      amount: i.amount ?? 1,
      unit: importUnit(i.unit),
      category: DEFAULT_CATEGORY as string | null,
    };
  });
  return convertAndAggregate(raw).map((i) => ({ ...i, category: DEFAULT_CATEGORY }));
}

/**
 * An ingredient in the import preview. `gap` marks one that arrived without a
 * name (#408) and ties the flat entry to its copy inside a component.
 */
export type PreviewIngredient = {
  name: string;
  amount?: number;
  unit?: string;
  gap?: number;
  omitted?: boolean;
};

type PreviewRecipe = {
  ingredients: PreviewIngredient[];
  components?: Array<{ name: string; ingredients: PreviewIngredient[] }>;
};

/** One unnamed ingredient the preview asks about. */
export type Gap = PreviewIngredient & {
  gap: number;
  /** Set when only a component lists this ingredient. */
  componentName?: string;
};

const sameQuantity = (a: PreviewIngredient, b: PreviewIngredient) =>
  (a.amount ?? null) === (b.amount ?? null) && (a.unit ?? "") === (b.unit ?? "");

/**
 * Turns missing names into "" and numbers the unnamed ingredients. A component
 * entry gets the number of the unnamed flat entry with the same amount and
 * unit, so that naming or leaving out one changes both.
 */
export function markUnnamed<T extends PreviewRecipe>(recipe: T): T {
  let next = 0;
  const clean = (i: PreviewIngredient): PreviewIngredient => ({
    name: typeof i.name === "string" ? i.name : "",
    amount: i.amount,
    unit: i.unit,
  });
  const ingredients = recipe.ingredients.map((raw) => {
    const i = clean(raw);
    return i.name.trim() ? i : { ...i, gap: next++ };
  });
  const flatGaps = ingredients.filter((i) => i.gap !== undefined);
  // Across all components: a flat entry has one copy at most.
  const taken = new Set<number>();
  const components = recipe.components?.map((c) => ({
    ...c,
    ingredients: c.ingredients.map((raw) => {
      const i = clean(raw);
      if (i.name.trim()) return i;
      const partner = flatGaps.find((f) => !taken.has(f.gap!) && sameQuantity(f, i));
      const gap = partner?.gap ?? next++;
      taken.add(gap);
      return { ...i, gap };
    }),
  }));
  return { ...recipe, ingredients, ...(components && { components }) };
}

/** The unnamed ingredients of a recipe, flat list first. */
export function gapsOf(recipe: PreviewRecipe): Gap[] {
  const gaps = new Map<number, Gap>();
  for (const i of recipe.ingredients) {
    if (i.gap !== undefined) gaps.set(i.gap, { ...i, gap: i.gap });
  }
  for (const c of recipe.components ?? []) {
    for (const i of c.ingredients) {
      if (i.gap !== undefined && !gaps.has(i.gap)) gaps.set(i.gap, { ...i, gap: i.gap, componentName: c.name });
    }
  }
  return [...gaps.values()];
}

export const isOpen = (i: PreviewIngredient) => !i.omitted && !i.name.trim();

/** Writes a name or "left out" to the flat entry and its component copy. */
export function patchGap<T extends PreviewRecipe>(
  recipe: T,
  gap: number,
  patch: { name?: string; omitted?: boolean }
): T {
  const apply = (list: PreviewIngredient[]) => list.map((i) => (i.gap === gap ? { ...i, ...patch } : i));
  return {
    ...recipe,
    ingredients: apply(recipe.ingredients),
    ...(recipe.components && {
      components: recipe.components.map((c) => ({ ...c, ingredients: apply(c.ingredients) })),
    }),
  };
}

/** The recipe as it is sent on: without left-out entries and preview markers. */
export function withoutOmitted<T extends PreviewRecipe>(recipe: T): T {
  const apply = (list: PreviewIngredient[]) =>
    list
      .filter((i) => !i.omitted)
      .map(({ name, amount, unit }) => ({ name: name.trim(), amount, unit }));
  return {
    ...recipe,
    ingredients: apply(recipe.ingredients),
    ...(recipe.components && {
      components: recipe.components.map((c) => ({ ...c, ingredients: apply(c.ingredients) })),
    }),
  };
}
