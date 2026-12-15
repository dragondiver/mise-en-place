import type { Prisma } from "@prisma/client";

/**
 * Reihenfolge der Zutaten eines Rezepts (#231): so, wie der Nutzer sie
 * gespeichert hat. `id` entscheidet nur bei gleicher Position, damit die
 * Ausgabe deterministisch bleibt. Jede Stelle, die Zutaten eines Rezepts
 * liest, nimmt diese Konstante.
 */
export const INGREDIENT_ORDER = [{ position: "asc" }, { id: "asc" }] satisfies Prisma.RecipeIngredientOrderByWithRelationInput[];
