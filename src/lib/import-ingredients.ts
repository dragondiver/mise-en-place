import { convertAndAggregate } from "./ingredient-aggregate";
import { toUnit, toUnitOrFallback, type Unit } from "./units";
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
  /** The component that lists this ingredient, if one does. */
  componentName?: string;
  /** Set when the flat list does not have it. */
  componentOnly: boolean;
  /** Another gap has the same amount and unit, so only the component tells them apart. */
  ambiguous: boolean;
};

const unitKey = (unit: string | undefined) => (unit ? (toUnit(unit) ?? unit.trim().toLowerCase()) : "");
const quantityKey = (i: PreviewIngredient) => `${i.amount ?? ""}|${unitKey(i.unit)}`;
const nameKey = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

/** A number or numeric text ("1,5"); anything else is no amount. */
function toAmount(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const n = Number(value.trim().replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

/** What an AI or scraper sent, as the recipe API accepts it: no nulls, numbers as numbers. */
function clean(raw: PreviewIngredient): PreviewIngredient {
  const amount = toAmount(raw.amount);
  return {
    name: typeof raw.name === "string" ? raw.name : "",
    ...(amount !== undefined && { amount }),
    ...(typeof raw.unit === "string" && raw.unit.trim() && { unit: raw.unit }),
  };
}

const cleanList = (list: PreviewIngredient[] | null | undefined) => (list ?? []).filter(Boolean).map(clean);

/**
 * Cleans the ingredients and numbers the unnamed ones. A component entry gets
 * the number of the unnamed flat entry with the same amount and unit, so that
 * naming or leaving out one changes both.
 */
export function markUnnamed<T extends PreviewRecipe>(recipe: T): T {
  const flat = cleanList(recipe.ingredients);
  const parts = recipe.components?.filter(Boolean).map((c) => ({
    ...c,
    ingredients: cleanList(c.ingredients),
    ...("instructions" in c && { instructions: c.instructions ?? [] }),
  }));
  const entries = (parts ?? []).flatMap((c) => c.ingredients);
  const unnamed = (list: PreviewIngredient[], key: string) =>
    list.filter((i) => !i.name.trim() && quantityKey(i) === key).length;
  const listed = new Set(flat.filter((i) => i.name.trim()).map((i) => nameKey(i.name)));

  let next = 0;
  const ingredients = flat.map((i) => {
    if (i.name.trim()) return i;
    // Only the flat entry lost its name and one component entry can be it: take that name.
    const key = quantityKey(i);
    const candidates = entries.filter(
      (e) => e.name.trim() && quantityKey(e) === key && !listed.has(nameKey(e.name))
    );
    if (candidates.length === 1 && unnamed(flat, key) === 1 && unnamed(entries, key) === 0) {
      return { ...i, name: candidates[0].name };
    }
    return { ...i, gap: next++ };
  });

  const flatGaps = ingredients.filter((i) => i.gap !== undefined);
  // Across all components: a flat entry has one copy at most.
  const taken = new Set<number>();
  const components = parts?.map((c) => ({
    ...c,
    ingredients: c.ingredients.map((i) => {
      if (i.name.trim()) return i;
      const partner = flatGaps.find((f) => !taken.has(f.gap!) && quantityKey(f) === quantityKey(i));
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
    if (i.gap !== undefined) gaps.set(i.gap, { ...i, gap: i.gap, componentOnly: false, ambiguous: false });
  }
  for (const c of recipe.components ?? []) {
    for (const i of c.ingredients) {
      if (i.gap === undefined) continue;
      const known = gaps.get(i.gap);
      if (known) known.componentName = c.name;
      else gaps.set(i.gap, { ...i, gap: i.gap, componentName: c.name, componentOnly: true, ambiguous: false });
    }
  }
  const all = [...gaps.values()];
  return all.map((g) => ({ ...g, ambiguous: all.some((o) => o !== g && quantityKey(o) === quantityKey(g)) }));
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

/**
 * The recipe as it is sent on: without left-out entries and preview markers. An
 * ingredient only a component had, named in the preview, joins the flat list, so
 * that every way of importing keeps it (and the shopping list gets it).
 */
export function withoutOmitted<T extends PreviewRecipe>(recipe: T): T {
  const apply = (list: PreviewIngredient[]) =>
    list
      .filter((i) => !i.omitted)
      .map(({ name, amount, unit }) => ({ name: name.trim(), amount, unit }));
  const fromComponents = gapsOf(recipe).filter((g) => g.componentOnly && !g.omitted && g.name.trim());
  return {
    ...recipe,
    ingredients: apply([...recipe.ingredients, ...fromComponents]),
    ...(recipe.components && {
      components: recipe.components.map((c) => ({ ...c, ingredients: apply(c.ingredients) })),
    }),
  };
}

/**
 * A translation of `withoutOmitted(before)`, with the left-out entries put back
 * where they were, so that they can still be taken over.
 */
export function restoreOmitted<T extends PreviewRecipe>(before: PreviewRecipe, translated: T): T {
  const marked = markUnnamed(translated);
  const offset = Math.max(-1, ...gapsOf(marked).map((g) => g.gap)) + 1;
  const merge = (now: PreviewIngredient[], old: PreviewIngredient[]) => {
    const list = [...now];
    old.forEach((i, at) => {
      if (i.omitted) list.splice(at, 0, { ...i, gap: offset + i.gap! });
    });
    return list;
  };
  const components = marked.components?.map((c, n) => ({
    ...c,
    ingredients: merge(c.ingredients, before.components?.[n]?.ingredients ?? []),
  }));
  return {
    ...marked,
    ingredients: merge(marked.ingredients, before.ingredients),
    ...(components && { components }),
  };
}
