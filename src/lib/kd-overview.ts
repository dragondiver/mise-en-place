/**
 * Reine Logik der Übersicht vor der Koch-Ansicht (/kd/recipes/[id]/overview):
 * die Zutatenliste nach Teilen, auf Portionen umgerechnet, und ihre Verteilung
 * auf zwei Spalten ohne Scrollen. Kein React, keine Datenbank.
 */
import { buildCookView, type CookIngredient, type CookRecipeInput } from "@/lib/cook-view";
import { formatQuantity, scaleAmount } from "@/lib/kd-servings";
import { otherIngredients } from "@/lib/recipe-tabs";

export type OverviewPart = {
  /** Name des Teils; leer, wenn das Rezept keine Teile hat. */
  name: string;
  emoji?: string;
  ingredients: CookIngredient[];
};

export type OverviewRecipeInput = CookRecipeInput & { servings: number };

/**
 * Alle Zutaten, bei Komponenten nach Teil getrennt. Mehrere Teile gibt es, wenn
 * mindestens zwei Komponenten Zutaten haben; sonst steht eine Liste ohne Namen
 * mit allen Zutaten des Rezepts da. Mengen sind schon auf `servings` umgerechnet
 * und als Text formatiert. Was in keinem Teil steht, folgt als Teil `othersName` (#401).
 */
export function buildOverviewParts(
  recipe: OverviewRecipeInput,
  servings: number,
  locale: string,
  othersName: string
): OverviewPart[] {
  const flatIngredient = (ri: CookRecipeInput["ingredients"][number]): CookIngredient => ({
    name: ri.ingredient.name,
    amount: formatQuantity(scaleAmount(Number(ri.amount), ri.unit, recipe.servings, servings), locale),
    unit: ri.unit,
  });
  const withIngredients = (recipe.components ?? []).filter((c) => c.ingredients.length > 0);

  if (withIngredients.length > 1) {
    const parts: OverviewPart[] = withIngredients.map((c) => ({
      name: c.name,
      emoji: c.emoji,
      ingredients: c.ingredients.map((i) => ({
        name: i.name,
        amount: formatQuantity(scaleAmount(i.amount, i.unit, recipe.servings, servings), locale),
        unit: i.unit ?? "",
      })),
    }));
    const others = otherIngredients(recipe.ingredients, withIngredients);
    if (others.length > 0) parts.push({ name: othersName, ingredients: others.map(flatIngredient) });
    return parts;
  }

  return [
    {
      name: "",
      ingredients: recipe.ingredients.map(flatIngredient),
    },
  ];
}

export type OverviewRow =
  | { kind: "heading"; name: string; emoji?: string }
  | { kind: "ingredient"; ingredient: CookIngredient };

/** Zeilen je Spalte, bis zu denen die erste Spalte vor der zweiten gefüllt wird (46 px je Zeile in 490 px Höhe). */
export const OVERVIEW_ROWS_PER_COLUMN = 10;

/**
 * Verteilt Überschriften und Zutaten auf zwei Spalten, die zusammen senkrecht gerollt werden.
 * Bis 2 × `rowsPerColumn` Zeilen füllt die erste Spalte bis `rowsPerColumn`, der Rest steht
 * rechts (nichts muss gerollt werden). Bei mehr Zeilen werden beide Spalten gleich lang, damit
 * die Liste nach unten rollt statt seitlich überzulaufen. Eine Überschrift steht nie allein
 * am Ende einer Spalte.
 */
export function layoutOverview(parts: OverviewPart[], rowsPerColumn = OVERVIEW_ROWS_PER_COLUMN): [OverviewRow[], OverviewRow[]] {
  const rows: OverviewRow[] = parts.flatMap((p) => [
    ...(p.name ? [{ kind: "heading", name: p.name, emoji: p.emoji } as OverviewRow] : []),
    ...p.ingredients.map((ingredient) => ({ kind: "ingredient", ingredient }) as OverviewRow),
  ]);
  let split = rows.length <= rowsPerColumn * 2 ? Math.min(rows.length, rowsPerColumn) : Math.ceil(rows.length / 2);
  // Überschrift am Ende der ersten Spalte: in die zweite.
  if (split > 0 && split < rows.length && rows[split - 1].kind === "heading") split -= 1;
  return [rows.slice(0, split), rows.slice(split)];
}

/** "N Schritte in M Teilen": Zahl der Schritte und der Teile mit Schritten. */
export function stepSummary(recipe: CookRecipeInput, locale = "de"): { steps: number; parts: number } {
  const view = buildCookView(recipe, locale);
  return { steps: view.tabs.reduce((sum, t) => sum + t.steps.length, 0), parts: view.tabs.length };
}
