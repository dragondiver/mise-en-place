/**
 * Kochbuch (#156): Zutaten-Index und Filter aus den vorhandenen Daten.
 *
 * Der Code rechnet, nicht das Modell: Schwellen und Regeln stehen hier als
 * Konstanten und reine Funktionen. Jeder Filter liefert drei Zustände —
 * `true`, `false` und `null` für "unbekannt". Ein fehlender Wert ist nie
 * ein "nein".
 */
import { prisma } from "@/lib/prisma";
import { INDEX_COLLATOR, compareIndexEntries, mainIngredientKey, searchKochbuch, type KochbuchFilter } from "@/lib/kochbuch-gruppen";

export { INDEX_OTHER_KEY, ingredientGroupKey, groupIngredientIndex, cleanMainIngredients, parseMainIngredients, filterIndexEntries, matchesIndexSearch, expandSearchTerms, searchKochbuch } from "@/lib/kochbuch-gruppen";
export type { KochbuchFilter } from "@/lib/kochbuch-gruppen";

/** EU-Regel "hoher Eiweißgehalt": mind. 20 % der Energie aus Eiweiß (4 kcal/g). */
export const PROTEIN_RICH_MIN_ENERGY_SHARE = 0.2;
/** 1 / 0,20 als ganze Zahl, für den exakten Vergleich in `isProteinRich`. */
const PROTEIN_RICH_MIN_ENERGY_SHARE_RECIPROCAL = 5;
/** Vorschlag in #156: mind. 3 g Ballaststoffe pro 100 kcal. */
export const FIBER_RICH_MIN_G_PER_100_KCAL = 3;
/** Schnell: Vorbereiten plus Kochen höchstens so viele Minuten. */
export const QUICK_MAX_MINUTES = 30;
/** Lange nicht gekocht: zuletzt geplant vor mehr als so vielen Wochen (oder nie). */
export const NOT_COOKED_WEEKS = 6;

export type Tri = boolean | null;

type NumLike = number | string | { toString(): string } | null | undefined;

/** In Hundertsteln als ganze Zahl, damit Grenzwerte mit Nachkommastellen exakt treffen (2,8 g * 4 = 11,2 ist als Float nicht gleich 56 * 0,2). */
function toHundredths(v: NumLike): number | null {
  const n = toNum(v);
  return n === null ? null : Math.round(n * 100);
}

function toNum(v: NumLike): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

/** proteinPerServing * 4 / caloriesPerServing >= 0.20. Ohne Werte (oder 0 kcal): unbekannt. */
export function isProteinRich(protein: NumLike, calories: NumLike): Tri {
  const p = toHundredths(protein);
  const kcal = toHundredths(calories);
  if (p === null || kcal === null || kcal <= 0) return null;
  // p * 4 / kcal >= 0,20 <=> p * 4 * 5 >= kcal, ohne Division und ohne Float-Konstante.
  return p * 4 * PROTEIN_RICH_MIN_ENERGY_SHARE_RECIPROCAL >= kcal;
}

/** fiberPerServing / caloriesPerServing * 100 >= 3. Ohne Werte (oder 0 kcal): unbekannt. */
export function isFiberRich(fiber: NumLike, calories: NumLike): Tri {
  const f = toHundredths(fiber);
  const kcal = toHundredths(calories);
  if (f === null || kcal === null || kcal <= 0) return null;
  return f * 100 >= kcal * FIBER_RICH_MIN_G_PER_100_KCAL;
}

/** prepTime + cookTime <= 30. Fehlt eine der beiden Zeiten: unbekannt. */
export function isQuick(prepTime: number | null, cookTime: number | null): Tri {
  if (prepTime === null || prepTime === undefined || cookTime === null || cookTime === undefined) {
    return null;
  }
  return prepTime + cookTime <= QUICK_MAX_MINUTES;
}

/**
 * Zuletzt geplant vor mehr als N Wochen oder nie → true. `lastPlanned` ist das
 * späteste MealPlan-Datum des Rezepts (auch in der Zukunft: Geplantes ist
 * nicht "lange nicht gekocht"). Hier gibt es kein "unbekannt": nie geplant
 * ist eine Tatsache.
 */
export function isNotCookedRecently(
  lastPlanned: Date | null,
  now: Date = new Date(),
  weeks: number = NOT_COOKED_WEEKS
): boolean {
  if (!lastPlanned) return true;
  const limit = now.getTime() - weeks * 7 * 24 * 60 * 60 * 1000;
  return lastPlanned.getTime() < limit;
}

export type KochbuchRecipe = {
  id: string;
  title: string;
  proteinRich: Tri;
  fiberRich: Tri;
  quick: Tri;
  notCookedRecently: boolean;
  lastPlanned: string | null;
};

export type IngredientIndexEntry = {
  name: string;
  recipes: { id: string; title: string }[];
};

type IndexSource = {
  id: string;
  title: string;
  mainIngredients: string[];
};

/**
 * Alphabetischer Index über die Hauptzutaten (#169). Gleiche Namen in anderer
 * Schreibung ("aubergine", "Aubergine") und mit oder ohne Plural-n
 * ("Kichererbse", "Kichererbsen") ergeben einen Eintrag; es gilt die längere
 * Form. Jedes Rezept pro Eintrag höchstens einmal.
 */
export function buildIngredientIndex(recipes: IndexSource[]): IngredientIndexEntry[] {
  const byName = new Map<string, IngredientIndexEntry>();
  for (const r of recipes) {
    for (const raw of r.mainIngredients) {
      const name = raw.trim();
      if (!name) continue;
      const key = mainIngredientKey(name);
      let entry = byName.get(key);
      if (!entry) {
        entry = { name, recipes: [] };
        byName.set(key, entry);
      }
      if (name.length > entry.name.length) entry.name = name;
      if (!entry.recipes.some((x) => x.id === r.id)) {
        entry.recipes.push({ id: r.id, title: r.title });
      }
    }
  }
  const entries = [...byName.values()];
  for (const e of entries) e.recipes.sort((a, b) => INDEX_COLLATOR.compare(a.title, b.title));
  return entries.sort(compareIndexEntries);
}

/** Rezepte, die noch kein Urteil haben. Sie fallen nicht still aus dem Kochbuch. */
export function unassignedRecipes(recipes: IndexSource[]): { id: string; title: string }[] {
  return recipes
    .filter((r) => !r.mainIngredients.some((m) => m.trim()))
    .map((r) => ({ id: r.id, title: r.title }))
    .sort((a, b) => INDEX_COLLATOR.compare(a.title, b.title));
}

export type SimilarRecipe = { id: string; title: string; shared: string[] };

/**
 * Ähnliche Rezepte (#158). Ähnlich ist ein Rezept nur, wenn beide dieselbe
 * wichtigste Hauptzutat haben (die erste der Liste) oder mindestens zwei
 * Hauptzutaten teilen. Eine gemeinsame Nebensache reicht nicht: Tomate macht
 * einen Dal nicht ähnlich zu Melanzane alla parmigiana. Lieber kein Vorschlag
 * als ein falscher. Sortiert nach gemeinsamen Hauptzutaten, dann gleicher
 * wichtigster Zutat, dann weniger anderen Hauptzutaten, dann Titel.
 */
export function rankSimilarRecipes(
  target: { id: string; mainIngredients: string[] },
  others: IndexSource[],
  limit: number = 5
): SimilarRecipe[] {
  const targetKeys = new Set(target.mainIngredients.map(mainIngredientKey));
  const targetPrimary = target.mainIngredients[0] ? mainIngredientKey(target.mainIngredients[0]) : null;
  return others
    .filter((r) => r.id !== target.id)
    .map((r) => {
      const unique = new Map(r.mainIngredients.map((n) => [mainIngredientKey(n), n.trim()]));
      const shared = [...unique.entries()].filter(([k]) => targetKeys.has(k)).map(([, n]) => n);
      const samePrimary =
        targetPrimary !== null && !!r.mainIngredients[0] && mainIngredientKey(r.mainIngredients[0]) === targetPrimary;
      return { id: r.id, title: r.title, shared, samePrimary, extra: unique.size - shared.length };
    })
    .filter((r) => r.samePrimary || r.shared.length >= 2)
    .sort(
      (a, b) =>
        b.shared.length - a.shared.length ||
        Number(b.samePrimary) - Number(a.samePrimary) ||
        a.extra - b.extra ||
        INDEX_COLLATOR.compare(a.title, b.title)
    )
    .slice(0, limit)
    .map(({ id, title, shared }) => ({ id, title, shared }));
}

export async function getKochbuch(familyId: string, now: Date = new Date()) {
  const rows = await prisma.recipe.findMany({
    where: { familyId },
    select: {
      id: true,
      title: true,
      prepTime: true,
      cookTime: true,
      caloriesPerServing: true,
      proteinPerServing: true,
      fiberPerServing: true,
      mainIngredients: true,
      mealPlans: { select: { date: true }, orderBy: { date: "desc" }, take: 1 },
    },
  });

  const recipes: KochbuchRecipe[] = rows
    .map((r) => {
      const lastPlanned = r.mealPlans[0]?.date ?? null;
      return {
        id: r.id,
        title: r.title,
        proteinRich: isProteinRich(r.proteinPerServing, r.caloriesPerServing),
        fiberRich: isFiberRich(r.fiberPerServing, r.caloriesPerServing),
        quick: isQuick(r.prepTime, r.cookTime),
        notCookedRecently: isNotCookedRecently(lastPlanned, now),
        lastPlanned: lastPlanned ? lastPlanned.toISOString().slice(0, 10) : null,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, "de"));

  return { recipes, index: buildIngredientIndex(rows), unassigned: unassignedRecipes(rows) };
}

/** Filter, die Sprachgeräte über `GET /api/agent/recipes` setzen können (#159). */
export const AGENT_RECIPE_FILTERS = ["proteinRich", "fiberRich", "quick"] as const satisfies readonly KochbuchFilter[];
export type AgentRecipeFilter = (typeof AGENT_RECIPE_FILTERS)[number];

/** Ein Rezept in der Kurzform für Sprachgeräte (#159): nur, was sich vorlesen lässt. */
export type RecipeSummary = {
  id: string;
  title: string;
  mainIngredients: string[];
  totalMinutes: number | null;
  servings: number;
};

/** Vorbereiten plus Kochen. Fehlt eine der beiden Zeiten, ist die Summe unbekannt, wie bei `isQuick`. */
export function totalMinutes(prepTime: number | null, cookTime: number | null): number | null {
  if (prepTime === null || prepTime === undefined || cookTime === null || cookTime === undefined) return null;
  return prepTime + cookTime;
}

/** Kurzform der Rezepte in der Reihenfolge von `ids`, nur aus der Familie. Fehlende IDs fallen weg. */
export async function recipeSummaries(familyId: string, ids: string[]): Promise<RecipeSummary[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.recipe.findMany({
    where: { familyId, id: { in: ids } },
    select: { id: true, title: true, mainIngredients: true, prepTime: true, cookTime: true, servings: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [
      {
        id: r.id,
        title: r.title,
        mainIngredients: r.mainIngredients,
        totalMinutes: totalMinutes(r.prepTime, r.cookTime),
        servings: r.servings,
      },
    ];
  });
}

/**
 * Rezeptsuche für Sprachgeräte (#159): dieselben Treffer wie Suchfeld und
 * Filter auf der Kochbuch-Seite (`searchKochbuch`), sortiert nach Titel.
 * `total` zählt alle Treffer, `recipes` hat höchstens `limit` davon.
 */
export async function searchKochbuchRecipes(
  familyId: string,
  query: string,
  filters: readonly AgentRecipeFilter[],
  limit: number,
  now: Date = new Date()
): Promise<{ total: number; recipes: RecipeSummary[] }> {
  const kochbuch = await getKochbuch(familyId, now);
  const found = new Set(searchKochbuch(kochbuch, query, filters).recipeIds);
  // kochbuch.recipes ist schon nach Titel sortiert.
  const ids = kochbuch.recipes.filter((r) => found.has(r.id)).map((r) => r.id);
  return { total: ids.length, recipes: await recipeSummaries(familyId, ids.slice(0, limit)) };
}
