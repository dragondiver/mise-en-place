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
 * An ingredient in the import preview. `gap` marks one the preview asks about
 * (#408) and ties the flat entry to its copy inside a component.
 */
export type PreviewIngredient = {
  name: string;
  amount?: number;
  unit?: string;
  gap?: number;
  omitted?: boolean;
  /** The name came without one, or was taken from a component: it can be edited. */
  askName?: boolean;
  /** The name was taken from a component. */
  adopted?: boolean;
  /** An amount without exactly one meaning, as it arrived. */
  amountText?: string;
  /** What has been typed for it; `amount` is set once this can be read. */
  amountInput?: string;
};

type PreviewRecipe = {
  ingredients: PreviewIngredient[];
  components?: Array<{ name: string; ingredients: PreviewIngredient[] }>;
};

/** One ingredient the preview asks about. */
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
const quantityKey = (i: PreviewIngredient) => `${i.amountText ?? i.amount ?? ""}|${unitKey(i.unit)}`;
const nameKey = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");

const FRACTIONS: Record<string, number> = {
  "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4,
  "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5, "⅙": 1 / 6, "⅚": 5 / 6,
  "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};

/**
 * The number an amount stands for, only where it has exactly one meaning: plain
 * numbers, a decimal comma or point, fractions. "2-3", "ca. 200", "200 g" or
 * "1.000" (a thousand or one?) give undefined, and the preview asks.
 */
export function readAmount(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text);

  const decimal = /^(\d*)[.,](\d+)$/.exec(text);
  if (decimal) {
    const [, whole, part] = decimal;
    if (part.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) return undefined;
    return Number(`${whole || 0}.${part}`);
  }

  const fraction = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (fraction) {
    const [, whole, top, bottom] = fraction;
    if (!Number(bottom) || (whole && Number(top) >= Number(bottom))) return undefined;
    return Number(whole ?? 0) + Number(top) / Number(bottom);
  }

  const sign = /^(\d*)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])$/.exec(text);
  return sign ? Number(sign[1]) + FRACTIONS[sign[2]] : undefined;
}

/**
 * What an AI or scraper sent, as the recipe API accepts it. An entry that is no
 * object (null) stays as a row to fill in or leave out, it must not just vanish.
 */
function clean(raw: unknown): PreviewIngredient {
  const i = (raw && typeof raw === "object" ? raw : { name: typeof raw === "string" ? raw : "" }) as {
    name?: unknown;
    amount?: unknown;
    unit?: unknown;
  };
  const amount = readAmount(i.amount);
  const absent = i.amount === undefined || i.amount === null || (typeof i.amount === "string" && !i.amount.trim());
  return {
    name: typeof i.name === "string" ? i.name : "",
    ...(amount !== undefined && { amount }),
    ...(amount === undefined &&
      !absent && { amountText: typeof i.amount === "string" ? i.amount.trim() : JSON.stringify(i.amount) }),
    ...(typeof i.unit === "string" && i.unit.trim() && { unit: i.unit }),
  };
}

const cleanList = (list: unknown) => (Array.isArray(list) ? list.map(clean) : []);

/** True while the amount still has to be typed in. */
export const needsAmount = (i: PreviewIngredient) => i.amountText !== undefined && i.amount === undefined;

export const isOpen = (i: PreviewIngredient) => !i.omitted && (!i.name.trim() || needsAmount(i));

/**
 * Cleans the ingredients and numbers the ones to ask about. A component entry
 * gets the number of the flat entry with the same name, amount and unit, so that
 * filling in or leaving out one changes both.
 */
export function markUnnamed<T extends PreviewRecipe>(recipe: T): T {
  const flat = cleanList(recipe.ingredients);
  const rawParts = Array.isArray(recipe.components) ? recipe.components : undefined;
  const parts = rawParts
    ?.filter((c) => {
      if (!c) console.warn("[recipe-import] empty component dropped");
      return Boolean(c);
    })
    .map((c) => ({
      ...c,
      ingredients: cleanList(c.ingredients),
      ...("instructions" in c && { instructions: c.instructions ?? [] }),
    }));
  const entries = (parts ?? []).flatMap((c) => c.ingredients);
  const listed = new Set(flat.filter((i) => i.name.trim()).map((i) => nameKey(i.name)));
  const gapOf = new Map<PreviewIngredient, number>();

  let next = 0;
  const ingredients = flat.map((i) => {
    if (i.name.trim()) return i.amountText === undefined ? i : { ...i, gap: next++ };
    // Only the flat entry lost its name. Offer the component's, if the amount
    // leaves one entry on each side; it is a guess, so it stays editable.
    const key = quantityKey(i);
    const flatSide = flat.filter((f) => quantityKey(f) === key);
    const componentSide = entries.filter((e) => quantityKey(e) === key);
    const [other] = componentSide;
    if (
      i.amount !== undefined &&
      flatSide.length === 1 &&
      componentSide.length === 1 &&
      other.name.trim() &&
      !listed.has(nameKey(other.name))
    ) {
      const gap = next++;
      gapOf.set(other, gap);
      return { ...i, name: other.name, gap, askName: true, adopted: true };
    }
    return { ...i, gap: next++, askName: true };
  });

  const flatGaps = ingredients.filter((i) => i.gap !== undefined);
  // Across all components: a flat entry has one copy at most.
  const taken = new Set<number>(gapOf.values());
  const components = parts?.map((c) => ({
    ...c,
    ingredients: c.ingredients.map((i) => {
      const adopted = gapOf.get(i);
      if (adopted !== undefined) return { ...i, gap: adopted, askName: true, adopted: true };
      const askName = !i.name.trim();
      if (!askName && i.amountText === undefined) return i;
      const partner = flatGaps.find(
        (f) => !taken.has(f.gap!) && quantityKey(f) === quantityKey(i) && nameKey(f.name) === nameKey(i.name)
      );
      const gap = partner?.gap ?? next++;
      taken.add(gap);
      return { ...i, gap, ...(askName && { askName }) };
    }),
  }));
  return { ...recipe, ingredients, components };
}

/** The ingredients the preview asks about, flat list first. */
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

/** Writes a name, an amount or "left out" to the flat entry and its component copy. */
export function patchGap<T extends PreviewRecipe>(
  recipe: T,
  gap: number,
  patch: { name?: string; amountInput?: string; omitted?: boolean }
): T {
  const apply = (list: PreviewIngredient[]) =>
    list.map((i) =>
      i.gap === gap
        ? { ...i, ...patch, ...(patch.amountInput !== undefined && { amount: readAmount(patch.amountInput) }) }
        : i
    );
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
 * ingredient only a component had, filled in in the preview, joins the flat list
 * unless that already has the name, so that it reaches the shopping list once.
 */
export function withoutOmitted<T extends PreviewRecipe>(recipe: T): T {
  const apply = (list: PreviewIngredient[]) =>
    list
      .filter((i) => !i.omitted)
      .map(({ name, amount, unit }) => ({ name: name.trim(), amount, unit }));
  const inFlat = new Set(recipe.ingredients.filter((i) => !i.omitted).map((i) => nameKey(i.name)));
  const fromComponents = gapsOf(recipe).filter(
    (g) => g.componentOnly && !g.omitted && !isOpen(g) && !inFlat.has(nameKey(g.name))
  );
  return {
    ...recipe,
    ingredients: apply([...recipe.ingredients, ...fromComponents]),
    ...(recipe.components && {
      components: recipe.components.map((c) => ({ ...c, ingredients: apply(c.ingredients) })),
    }),
  };
}

/**
 * A translation of `withoutOmitted(before)`, with what the preview still asks
 * about put back: left-out entries where they were, so that they can still be
 * taken over, open amounts, which were not sent, and the mark on a name that is
 * only a guess.
 */
export function restoreOmitted<T extends PreviewRecipe>(before: PreviewRecipe, translated: T): T {
  const marked = markUnnamed(translated);
  const offset = Math.max(-1, ...gapsOf(marked).map((g) => g.gap)) + 1;
  const merge = (now: PreviewIngredient[], old: PreviewIngredient[]) => {
    const list = [...now];
    old
      .filter((i) => !i.omitted)
      .forEach((i, at) => {
        if (!(needsAmount(i) || i.adopted) || !list[at]) return;
        const entry = { ...list[at], gap: offset + i.gap! };
        if (needsAmount(i)) {
          delete entry.amount;
          Object.assign(entry, { amountText: i.amountText, amountInput: i.amountInput });
        }
        if (i.adopted) Object.assign(entry, { askName: true, adopted: true });
        else if (!entry.name.trim()) entry.askName = true;
        list[at] = entry;
      });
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
