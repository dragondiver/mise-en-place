/**
 * Daten für die Rezeptauswahl am Küchen-Display (/kd/recipes). Eigene
 * Abfragen statt /api/recipes: Das Display braucht nur Titel, Bild und Zeit,
 * und /api/recipes sowie /api/agent/* bleiben für andere Aufrufer unberührt.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fuzzyRecipeIds } from "@/lib/recipes";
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
 * Suche in allen Rezepten der Familie: Titel, Zutat (RecipeIngredient und die
 * Zutaten der Komponenten), danach die Tippfehler-Treffer von fuzzyRecipeIds.
 * Wörtliche Treffer stehen alphabetisch vorn, Tippfehler-Treffer danach.
 */
export async function kdSearch(familyId: string, query: string): Promise<KdRecipeCard[]> {
  const q = query.trim();
  if (!q) return [];
  const needle = q.toLocaleLowerCase();

  const withComponents = await prisma.recipe.findMany({
    where: { familyId, components: { not: Prisma.DbNull } },
    select: { id: true, components: true },
  });
  const componentIds = withComponents
    .filter((r) => componentIngredientNames(r.components).some((n) => n.toLocaleLowerCase().includes(needle)))
    .map((r) => r.id);

  const exact = await prisma.recipe.findMany({
    where: {
      familyId,
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { ingredients: { some: { ingredient: { name: { contains: q, mode: "insensitive" } } } } },
        { id: { in: componentIds } },
      ],
    },
    select: CARD_SELECT,
    orderBy: { title: "asc" },
    take: KD_LIST_LIMIT,
  });

  const known = new Set(exact.map((r) => r.id));
  const fuzzyIds = (await fuzzyRecipeIds(q, familyId, KD_LIST_LIMIT)).filter((id) => !known.has(id));
  let fuzzy: CardRow[] = [];
  if (fuzzyIds.length > 0) {
    const found = await prisma.recipe.findMany({ where: { id: { in: fuzzyIds }, familyId }, select: CARD_SELECT });
    const rank = new Map(fuzzyIds.map((id, i) => [id, i]));
    fuzzy = found.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  }
  return [...exact, ...fuzzy].slice(0, KD_LIST_LIMIT).map(toCard);
}
