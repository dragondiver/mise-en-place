import type { ScrapedComponent } from "@/lib/recipe-scraper";

type IngredientLike = { name: string; amount?: number; unit?: string };

/** Ab so vielen Zutaten lohnt sich der KI-Aufruf. */
export const MIN_INGREDIENTS_FOR_COMPONENTS = 6;

/**
 * Heuristik: Der Titel deutet auf mehrere Komponenten ("X mit Y Z", "X & Y",
 * "X + Y", "X und Y"). "Kartoffelsalat mit Würstchen" trifft nicht (nur ein
 * Wort nach "mit"), "Burger mit Pommes und Dip" schon.
 */
export function titleSuggestsMultipleComponents(title: string): boolean {
  return /\s+mit\s+\S+\s+\S+|\s+&\s+|\s+\+\s+|\s+und\s+/i.test(title);
}

/** Titel und Zutatenzahl sprechen dafür, die Zutaten in Komponenten zu zerlegen. */
export function shouldClassifyComponents(title: string, ingredientCount: number): boolean {
  return (
    ingredientCount >= MIN_INGREDIENTS_FOR_COMPONENTS && titleSuggestsMultipleComponents(title)
  );
}

/**
 * Jeden Schritt der Komponente zuordnen, deren Name (ein Wort > 3 Zeichen)
 * darin vorkommt. Schritte ohne Treffer gehören zur zuletzt erkannten
 * Komponente; vor dem ersten Treffer bleiben sie ohne Zuordnung (der Aufrufer
 * zeigt die flache Schrittliste weiterhin als Rückfall).
 */
export function assignInstructionsToComponents(
  instructions: string[],
  components: ScrapedComponent[]
): void {
  let currentIdx = -1;
  for (const step of instructions) {
    const lower = step.toLowerCase();
    const matchedIdx = components.findIndex((c) =>
      c.name
        .toLowerCase()
        .split(/[\s-]+/)
        .some((word) => word.length > 3 && lower.includes(word))
    );
    if (matchedIdx !== -1) currentIdx = matchedIdx;
    if (currentIdx !== -1) components[currentIdx].instructions.push(step);
  }
}

/**
 * Zutaten per KI in Komponenten zerlegen und die Schritte zuordnen.
 * Liefert undefined, wenn die KI keine sinnvolle Aufteilung sieht oder der
 * Aufruf fehlschlägt (Fehler wird geloggt, nicht geworfen).
 */
export async function classifyRecipeComponents(recipe: {
  title: string;
  ingredients: IngredientLike[];
  instructions: string[];
}): Promise<ScrapedComponent[] | undefined> {
  try {
    const { classifyComponentsWithAI } = await import("@/lib/ai");
    const classified = await classifyComponentsWithAI(
      recipe.title,
      recipe.ingredients,
      recipe.instructions
    );
    if (!classified) return undefined;

    const components: ScrapedComponent[] = classified.map((c) => ({
      name: c.name,
      ingredients: c.ingredientIndices
        .map((idx) => recipe.ingredients[idx])
        .filter((ing): ing is NonNullable<typeof ing> => ing !== undefined)
        .map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
      instructions: [],
    }));
    assignInstructionsToComponents(recipe.instructions, components);
    return components;
  } catch (err) {
    console.error("[component-classification] KI-Klassifikation fehlgeschlagen:", err);
    return undefined;
  }
}

/**
 * Für alle Rezepte ohne Komponenten, deren Titel und Zutatenzahl passen,
 * die Klassifikation anstoßen. Verändert die Rezepte in place.
 */
export async function classifyComponentsForRecipes(
  recipes: Array<{
    title: string;
    ingredients: IngredientLike[];
    instructions: string[];
    components?: ScrapedComponent[];
  }>
): Promise<void> {
  await Promise.all(
    recipes
      .filter((r) => !r.components && shouldClassifyComponents(r.title, r.ingredients.length))
      .map(async (recipe) => {
        const components = await classifyRecipeComponents(recipe);
        if (components) recipe.components = components;
      })
  );
}
