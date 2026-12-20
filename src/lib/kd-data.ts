/**
 * Daten für die Rezeptauswahl am Küchen-Display (/kd/recipes). Eigene
 * Abfragen statt /api/recipes: Das Display braucht nur Titel, Bild und Zeit,
 * und /api/recipes sowie /api/agent/* bleiben für andere Aufrufer unberührt.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fuzzyRecipeIds } from "@/lib/recipes";
import { expandSearchTerms, searchKochbuch } from "@/lib/kochbuch-gruppen";
import { getKochbuch } from "@/lib/kochbuch";
import { CUISINES, type Cuisine } from "@/lib/cuisines";
import type { KdKochbuchFilter } from "@/lib/kd-kochbuch";
import { parseSearchQuery } from "@/lib/kd-query";
import { berlinDateString, sortByMealType } from "@/lib/kd-today";
import type { MealType } from "@/lib/meal-types";

export type KdRecipeCard = {
  id: string;
  title: string;
  imageUrl: string | null;
  /** Portionen laut Rezept. */
  servings: number;
  /** Vorbereiten plus Kochen in Minuten; null, wenn keine Zeit eingetragen ist. */
  minutes: number | null;
};

export type KdTodayEntry = {
  mealType: MealType;
  /** Portionen laut Wochenplan. */
  servings: number;
  recipe: KdRecipeCard;
};

const CARD_SELECT = {
  id: true,
  title: true,
  imageUrl: true,
  servings: true,
  prepTime: true,
  cookTime: true,
} satisfies Prisma.RecipeSelect;

type CardRow = Prisma.RecipeGetPayload<{ select: typeof CARD_SELECT }>;

/**
 * Obergrenze der Suchtreffer. Sie ist nur Schutz vor einer unbegrenzten Antwort
 * und liegt weit über jeder Rezeptsammlung einer Familie; die Favoriten haben
 * keine Grenze, damit nichts still fehlt.
 */
export const KD_LIST_LIMIT = 1000;

export function toCard(r: CardRow): KdRecipeCard {
  const minutes = (r.prepTime ?? 0) + (r.cookTime ?? 0);
  return {
    id: r.id,
    title: r.title,
    imageUrl: r.imageUrl,
    servings: r.servings,
    minutes: minutes > 0 ? minutes : null,
  };
}

/** Was die Familie heute (Kalendertag in Berlin) im Wochenplan stehen hat, in Tagesreihenfolge. */
export async function kdToday(familyId: string, now: Date = new Date()): Promise<{ date: string; entries: KdTodayEntry[] }> {
  const date = berlinDateString(now);
  const rows = await prisma.mealPlan.findMany({
    where: { familyId, date: new Date(date) },
    select: { mealType: true, servings: true, recipe: { select: CARD_SELECT } },
    // Mehrere Rezepte in einer Mahlzeit in der Reihenfolge, in der sie eingetragen wurden;
    // sortByMealType sortiert stabil und behält sie bei.
    orderBy: { createdAt: "asc" },
  });
  return {
    date,
    entries: sortByMealType(rows).map((r) => ({ mealType: r.mealType, servings: r.servings, recipe: toCard(r.recipe) })),
  };
}

/** Favoriten der ganzen Familie: Rezepte, die irgendein Mitglied markiert hat. */
export async function kdFavorites(familyId: string): Promise<KdRecipeCard[]> {
  const rows = await prisma.recipe.findMany({
    where: { familyId, favorites: { some: { user: { familyId } } } },
    select: CARD_SELECT,
    orderBy: { title: "asc" },
  });
  return rows.map(toCard);
}

/** Die zuletzt angelegten Rezepte der Familie, neueste zuerst. */
export async function kdNewest(familyId: string, limit = 20): Promise<KdRecipeCard[]> {
  const rows = await prisma.recipe.findMany({
    where: { familyId },
    select: CARD_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  return rows.map(toCard);
}

/**
 * Das Kochbuch fürs Display (#349): dieselben Filter und derselbe Treffer wie die Kochbuch-Seite
 * (`searchKochbuch`), aber als flache Liste nach Titel statt nach Hauptzutat gruppiert.
 * `cuisines` sind alle Küchen, zu denen die Familie Rezepte hat (unabhängig von den gesetzten
 * Filtern, damit die Zeile stehen bleibt), in der festen Reihenfolge von `CUISINES`.
 */
export async function kdKochbuch(
  familyId: string,
  filters: readonly KdKochbuchFilter[],
  cuisine: Cuisine | null,
  now: Date = new Date()
): Promise<{ recipes: KdRecipeCard[]; cuisines: Cuisine[] }> {
  const kochbuch = await getKochbuch(familyId, now);
  const cuisines = CUISINES.filter((c) => kochbuch.recipes.some((r) => r.cuisine === c));
  const { recipeIds } = searchKochbuch(kochbuch, "", filters, cuisine);
  const found = new Set(recipeIds);
  // kochbuch.recipes ist schon nach Titel sortiert.
  const ids = kochbuch.recipes.filter((r) => found.has(r.id)).map((r) => r.id);
  if (ids.length === 0) return { recipes: [], cuisines };
  const rows = await prisma.recipe.findMany({ where: { familyId, id: { in: ids } }, select: CARD_SELECT });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return { recipes: ids.flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : [])), cuisines };
}

/** Zutatennamen der Komponenten eines Rezepts (Recipe.components ist Json). */
function componentIngredientNames(components: unknown): string[] {
  if (!Array.isArray(components)) return [];
  return components.flatMap((c) => {
    const list = (c as { ingredients?: unknown } | null)?.ingredients;
    if (!Array.isArray(list)) return [];
    return list.map((i) => (i as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === "string");
  });
}

/**
 * Trifft, wenn ein Wort des Textes mit dem Begriff beginnt oder endet ("Ei" trifft Eier, nicht Reis).
 * Das Wortende zählt erst ab 4 Buchstaben ("Ei" trifft Kartoffelbrei nicht, "Sahne" trifft Schlagsahne).
 * Bindestriche trennen Wörter ("Eier" trifft Tomaten-Eiersalat).
 */
function wordMatches(text: string, needles: string[]): boolean {
  return text
    .toLocaleLowerCase("de")
    .split(/[^\p{L}\p{N}]+/u)
    .some((w) => needles.some((n) => w.startsWith(n) || (Array.from(n).length >= 4 && w.endsWith(n))));
}

/**
 * IDs der Rezepte, in denen ein Ausschlusswort (oder Synonym) als Wortanfang
 * oder Wortende in Titel, Zutat oder Komponenten-Zutat steht. Ein Teilstring
 * mitten im Wort zählt nicht ("ohne Ei" lässt Reis und Fleisch stehen).
 */
async function excludedRecipeIds(
  familyId: string,
  excludeWords: string[],
  componentNames: Array<{ id: string; names: string[] }>
): Promise<Set<string>> {
  const out = new Set<string>();
  if (excludeWords.length === 0) return out;
  const needles = excludeWords.flatMap((w) => expandSearchTerms(w)).map((t) => t.toLocaleLowerCase("de"));
  for (const r of componentNames) if (r.names.some((n) => wordMatches(n, needles))) out.add(r.id);
  const rows = await prisma.recipe.findMany({
    where: { familyId },
    select: { id: true, title: true, ingredients: { select: { ingredient: { select: { name: true } } } } },
  });
  for (const r of rows) {
    if (wordMatches(r.title, needles) || r.ingredients.some((i) => wordMatches(i.ingredient.name, needles))) out.add(r.id);
  }
  return out;
}

/**
 * Suche in allen Rezepten der Familie (#281). Die Anfrage wird in Wörter
 * geteilt (`parseSearchQuery`, Füllwörter fallen weg), jedes Wort läuft einzeln
 * durch die Suche: Titel, Zutat (RecipeIngredient und Komponenten), auch über
 * Synonyme, danach die Tippfehler-Treffer von fuzzyRecipeIds. Je mehr Wörter auf
 * ein Rezept passen, desto weiter vorn steht es; bei gleicher Zahl kommen
 * wörtliche Treffer (alphabetisch) vor den Tippfehler-Treffern.
 *
 * Wörter nach "ohne"/"kein…" (#343) schließen aus: Ein Rezept fällt heraus,
 * wenn so ein Wort (mit Synonymen) als Wortanfang oder Wortende im Titel, in einer Zutat oder in
 * einer Komponenten-Zutat steht; Tippfehler-Treffer schließen nicht aus. Bleiben
 * nur Ausschlüsse ("ohne Sahne"), kommen alle übrigen Rezepte der Familie,
 * alphabetisch.
 */
export async function kdSearch(familyId: string, query: string): Promise<KdRecipeCard[]> {
  const { include: words, exclude } = parseSearchQuery(query);
  if (words.length === 0 && exclude.length === 0) return [];

  const withComponents = await prisma.recipe.findMany({
    where: { familyId, components: { not: Prisma.DbNull } },
    select: { id: true, components: true },
  });
  const componentNames = withComponents.map((r) => ({
    id: r.id,
    names: componentIngredientNames(r.components).map((n) => n.toLocaleLowerCase()),
  }));

  const excludedIds = await excludedRecipeIds(familyId, exclude, componentNames);

  type Hit = { count: number; exact: number; title: string; fuzzyRank: number };
  const hits = new Map<string, Hit>();
  const hit = (id: string, title: string | null, isExact: boolean, rank: number) => {
    const h = hits.get(id) ?? { count: 0, exact: 0, title: "", fuzzyRank: rank };
    h.count += 1;
    if (isExact) h.exact += 1;
    if (title !== null) h.title = title;
    h.fuzzyRank = Math.min(h.fuzzyRank, rank);
    hits.set(id, h);
  };

  await Promise.all(
    words.map(async (word) => {
      const terms = expandSearchTerms(word);
      const needles = terms.map((t) => t.toLocaleLowerCase());
      const componentIds = componentNames
        .filter((r) => r.names.some((n) => needles.some((needle) => n.includes(needle))))
        .map((r) => r.id);
      const exact = await prisma.recipe.findMany({
        where: {
          familyId,
          OR: [
            ...terms.flatMap((t) => [
              { title: { contains: t, mode: "insensitive" as const } },
              { ingredients: { some: { ingredient: { name: { contains: t, mode: "insensitive" as const } } } } },
            ]),
            { id: { in: componentIds } },
          ],
        },
        select: { id: true, title: true },
        take: KD_LIST_LIMIT,
      });
      const known = new Set(exact.map((r) => r.id));
      for (const r of exact) hit(r.id, r.title, true, Infinity);
      const fuzzyIds = (await fuzzyRecipeIds(word, familyId, KD_LIST_LIMIT)).filter((id) => !known.has(id));
      fuzzyIds.forEach((id, i) => hit(id, null, false, i));
    })
  );

  if (words.length === 0) {
    const rest = await prisma.recipe.findMany({
      where: { familyId, id: { notIn: [...excludedIds] } },
      select: CARD_SELECT,
      orderBy: { title: "asc" },
      take: KD_LIST_LIMIT,
    });
    return rest.sort((a, b) => a.title.localeCompare(b.title, "de")).map(toCard);
  }

  const ranked = [...hits.entries()].filter(([id]) => !excludedIds.has(id)).sort(([, a], [, b]) => {
    if (a.count !== b.count) return b.count - a.count;
    if (a.exact !== b.exact) return b.exact - a.exact;
    return a.exact > 0 ? a.title.localeCompare(b.title, "de") : a.fuzzyRank - b.fuzzyRank;
  });
  const order = ranked.slice(0, KD_LIST_LIMIT).map(([id]) => id);
  const cards = await prisma.recipe.findMany({ where: { id: { in: order }, familyId }, select: CARD_SELECT });
  const byId = new Map(cards.map((r) => [r.id, r]));
  return order.flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
}
