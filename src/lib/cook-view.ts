import { formatAmount } from "@/lib/format-amount";
import { scaleAmount } from "@/lib/kd-servings";
import { otherIngredients } from "@/lib/recipe-tabs";

/**
 * Reine Logik der Koch-Ansicht (/kd/recipes/[id]): welche Schritte und Zutaten
 * es gibt, welche Zutat zu welchem Schritt gehört und in welcher Reihenfolge
 * die Zutaten am Rand stehen. Kein React, keine Datenbank.
 */

export type CookIngredient = {
  name: string;
  /** Menge, schon als Text formatiert ("300", "1,5"); leer, wenn es keine gibt. */
  amount: string;
  /** Einheiten-Schlüssel ("g", "el") oder leer. */
  unit: string;
};

export type CookTab = {
  /** Name der Komponente; leer, wenn es keine Reiter gibt. */
  name: string;
  emoji?: string;
  steps: string[];
  ingredients: CookIngredient[];
};

export type CookView = {
  tabs: CookTab[];
  /** Reiterzeile zeigen? Nur bei mehr als einer Komponente mit eigenen Schritten. */
  showTabs: boolean;
  /**
   * Zutaten, die in keinem Reiter stehen (#401); leer ohne Reiterzeile. Bewusst
   * neben den Reitern: deren Zutaten bestimmen den Fingerabdruck der
   * gespeicherten Schritt-Zuordnung.
   */
  others: CookIngredient[];
};

export type CookRecipeInput = {
  /** Portionen des Rezepts; nur nötig, wenn buildCookView auf andere Portionen umrechnet. */
  servings?: number;
  instructions: string[];
  components: Array<{
    name: string;
    emoji?: string;
    ingredients: Array<{ name: string; amount?: number; unit?: string }>;
    instructions: string[];
  }> | null;
  ingredients: Array<{ amount: string; unit: string; ingredient: { name: string } }>;
};

function amountText(value: number | undefined | null, locale: string): string {
  if (value == null || !Number.isFinite(value)) return "";
  return formatAmount(value, locale);
}

function cleanSteps(steps: string[] | null | undefined): string[] {
  return (steps ?? []).map((s) => s.trim()).filter(Boolean);
}

/**
 * Baut aus dem Rezept, wie es `GET /api/recipes/[id]` liefert, die Reiter. Mit `servings` (und `recipe.servings`) sind die Mengen auf diese Portionen umgerechnet.
 * Reiter gibt es nur, wenn mindestens zwei Komponenten eigene Schritte haben;
 * dann besteht jeder Reiter aus einer solchen Komponente und ihren Zutaten.
 * Sonst gibt es einen namenlosen Reiter mit den `instructions` des Rezepts und
 * allen Zutaten. Sind die `instructions` leer, aber genau eine Komponente hat
 * Schritte, gelten deren Schritte.
 */
export function buildCookView(recipe: CookRecipeInput, locale = "de", servings?: number): CookView {
  // Mengen auf `servings` umrechnen (kd-servings); ohne Angabe bleiben sie, wie sie sind.
  const amount = (value: number | undefined | null, unit: string | undefined) =>
    amountText(
      servings != null && recipe.servings != null ? scaleAmount(value, unit, recipe.servings, servings) : value,
      locale
    );
  const withSteps = (recipe.components ?? []).filter((c) => cleanSteps(c.instructions).length > 0);

  const flatIngredient = (ri: CookRecipeInput["ingredients"][number]): CookIngredient => ({
    name: ri.ingredient.name,
    amount: amount(Number(ri.amount), ri.unit),
    unit: ri.unit,
  });

  if (withSteps.length > 1) {
    return {
      others: otherIngredients(recipe.ingredients, withSteps).map(flatIngredient),
      showTabs: true,
      tabs: withSteps.map((c) => ({
        name: c.name,
        emoji: c.emoji,
        steps: cleanSteps(c.instructions),
        ingredients: c.ingredients.map((i) => ({
          name: i.name,
          amount: amount(i.amount, i.unit),
          unit: i.unit ?? "",
        })),
      })),
    };
  }

  const flatSteps = cleanSteps(recipe.instructions);
  return {
    showTabs: false,
    others: [],
    tabs: [
      {
        name: "",
        steps: flatSteps.length > 0 ? flatSteps : cleanSteps(withSteps[0]?.instructions),
        ingredients: recipe.ingredients.map(flatIngredient),
      },
    ],
  };
}

/**
 * Namensvergleich: Der Zutatenname kommt im Schritttext vor, Groß- und
 * Kleinschreibung egal. Er muss an einer Wortgrenze beginnen, damit "Ei" nicht
 * in "Reis" gefunden wird; am Ende darf das Wort weitergehen ("Zwiebel" in
 * "Zwiebeln"). Gibt die Indizes der Zutaten zurück, in Rezeptreihenfolge.
 */
export function matchIngredientsByName(step: string, ingredients: Pick<CookIngredient, "name">[]): number[] {
  const text = step.toLocaleLowerCase();
  const hits: number[] = [];
  ingredients.forEach((ing, index) => {
    const name = ing.name.trim().toLocaleLowerCase();
    if (!name) return;
    let from = 0;
    for (;;) {
      const at = text.indexOf(name, from);
      if (at === -1) return;
      const before = at === 0 ? "" : text[at - 1];
      if (before === "" || !/\p{L}|\p{N}/u.test(before)) {
        hits.push(index);
        return;
      }
      from = at + 1;
    }
  });
  return hits;
}

/**
 * Welche Zutaten ein Schritt braucht. `stored` ist die Stelle für eine
 * gespeicherte Zuordnung (mise-en-place#221): Ist sie da, gilt sie und der
 * Namensvergleich bleibt aus; sonst entscheidet der Namensvergleich.
 */
export function neededIngredients(
  step: string,
  ingredients: Pick<CookIngredient, "name">[],
  stored?: number[] | null
): number[] {
  if (stored) return stored.filter((i) => Number.isInteger(i) && i >= 0 && i < ingredients.length);
  return matchIngredientsByName(step, ingredients);
}

/**
 * Reihenfolge am Rand: erst die benötigten, dann die übrigen; innerhalb jeder
 * Gruppe die Reihenfolge des Rezepts.
 */
export function sortIngredientsForStep(count: number, needed: number[]): Array<{ index: number; needed: boolean }> {
  const set = new Set(needed);
  const all = Array.from({ length: count }, (_, index) => index);
  return [
    ...all.filter((i) => set.has(i)).map((index) => ({ index, needed: true })),
    ...all.filter((i) => !set.has(i)).map((index) => ({ index, needed: false })),
  ];
}
