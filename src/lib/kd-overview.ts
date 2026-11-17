/**
 * Reine Logik der Übersicht vor der Koch-Ansicht (/kd/recipes/[id]/overview):
 * die Zutatenliste nach Teilen, auf Portionen umgerechnet, und ihre Verteilung
 * auf zwei Spalten ohne Scrollen. Kein React, keine Datenbank.
 */
import { buildCookView, type CookIngredient, type CookRecipeInput } from "@/lib/cook-view";
import { formatQuantity, scaleAmount } from "@/lib/kd-servings";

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
 * und als Text formatiert.
 */
export function buildOverviewParts(recipe: OverviewRecipeInput, servings: number, locale = "de"): OverviewPart[] {
  const withIngredients = (recipe.components ?? []).filter((c) => c.ingredients.length > 0);

  if (withIngredients.length > 1) {
    return withIngredients.map((c) => ({
      name: c.name,
      emoji: c.emoji,
      ingredients: c.ingredients.map((i) => ({
        name: i.name,
        amount: formatQuantity(scaleAmount(i.amount, i.unit, recipe.servings, servings), locale),
        unit: i.unit ?? "",
      })),
    }));
  }

  return [
    {
      name: "",
      ingredients: recipe.ingredients.map((ri) => ({
        name: ri.ingredient.name,
        amount: formatQuantity(scaleAmount(Number(ri.amount), ri.unit, recipe.servings, servings), locale),
        unit: ri.unit,
      })),
    },
  ];
}

export type OverviewRow =
  | { kind: "heading"; name: string; emoji?: string }
  | { kind: "ingredient"; ingredient: CookIngredient };

export type OverviewLayout = {
  /** Zwei Spalten, jede höchstens `rowsPerColumn` Zeilen. */
  columns: [OverviewRow[], OverviewRow[]];
  /** Zutaten, die keinen Platz mehr hatten. */
  hidden: number;
};

/** Zeilen je Spalte in der Übersicht (46 px je Zeile in 490 px Höhe). */
export const OVERVIEW_ROWS_PER_COLUMN = 10;

/**
 * Verteilt Überschriften und Zutaten auf zwei Spalten. Eine Überschrift steht
 * nie allein am Spaltenende. Passt nicht alles, bleibt in der zweiten Spalte
 * die letzte Zeile für "+ N weitere" frei; `hidden` zählt nur Zutaten.
 */
export function layoutOverview(parts: OverviewPart[], rowsPerColumn = OVERVIEW_ROWS_PER_COLUMN): OverviewLayout {
  const rows: OverviewRow[] = parts.flatMap((p) => [
    ...(p.name ? [{ kind: "heading", name: p.name, emoji: p.emoji } as OverviewRow] : []),
    ...p.ingredients.map((ingredient) => ({ kind: "ingredient", ingredient }) as OverviewRow),
  ]);

  function fill(capacity: number, from: number): { taken: OverviewRow[]; next: number } {
    const taken: OverviewRow[] = [];
    let i = from;
    while (i < rows.length && taken.length < capacity) {
      // Überschrift ohne Platz für ihre erste Zutat: in die nächste Spalte.
      if (rows[i].kind === "heading" && taken.length + 1 >= capacity) break;
      taken.push(rows[i]);
      i++;
    }
    return { taken, next: i };
  }

  const first = fill(rowsPerColumn, 0);
  let second = fill(rowsPerColumn, first.next);
  if (second.next < rows.length) second = fill(rowsPerColumn - 1, first.next);
  const hidden = rows.slice(second.next).filter((r) => r.kind === "ingredient").length;
  return { columns: [first.taken, second.taken], hidden };
}

/** "N Schritte in M Teilen": Zahl der Schritte und der Teile mit Schritten. */
export function stepSummary(recipe: CookRecipeInput, locale = "de"): { steps: number; parts: number } {
  const view = buildCookView(recipe, locale);
  return { steps: view.tabs.reduce((sum, t) => sum + t.steps.length, 0), parts: view.tabs.length };
}
