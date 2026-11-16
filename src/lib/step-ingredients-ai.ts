/**
 * Zuordnung "Schritt -> Zutaten" für ein Rezept berechnen (mise-en-place#221):
 * Reiter aus der Koch-Ansicht bauen, das Modell fragen, die Antwort prüfen.
 * Gemeinsam für den Speicherweg (recipes.ts) und das Nachlauf-Skript.
 * Ohne Datenbank und ohne `next/server`, damit das Skript es laden kann.
 */
import { assignStepIngredients } from "./ai";
import { buildCookView, type CookRecipeInput } from "./cook-view";
import {
  assignTabOf,
  buildStoredStepIngredients,
  type StoredStepIngredients,
} from "./step-ingredients";

/**
 * null, wenn es nichts zuzuordnen gibt, das Modell fehlschlägt oder nichts
 * Brauchbares antwortet. Wirft nicht.
 */
export async function computeStepIngredients(
  recipe: CookRecipeInput & { title: string }
): Promise<StoredStepIngredients | null> {
  const view = buildCookView(recipe);
  const tabs = view.tabs.map(assignTabOf);
  // Ohne Schritte oder ohne Zutaten gibt es nichts zuzuordnen.
  if (!tabs.some((t) => t.steps.length > 0 && t.ingredients.length > 0)) return null;
  const assigned = await assignStepIngredients(recipe.title, tabs);
  if (!assigned) return null;
  return buildStoredStepIngredients(tabs, assigned);
}
