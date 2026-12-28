/**
 * Die Zutaten- und Einkaufskategorien — die eine Liste hinter den KI-Prompts,
 * dem Kategorien-Endpunkt, den Formularen und den Einkaufs-Eingängen
 * (`shoppingCategorySchema`). Das Rezept-Schema prüft die Kategorie nicht.
 *
 * Client-safe: keine Server-Imports.
 */
export const INGREDIENT_CATEGORIES = [
  "Obst & Gemüse",
  "Fleisch & Fisch",
  "Milchprodukte & Eier",
  "Brot & Backwaren",
  "Nudeln, Reis & Getreide",
  "Konserven & Fertigprodukte",
  "Gewürze & Kräuter",
  "Öle & Essig",
  "Tiefkühl",
  "Getränke",
  "Sonstiges",
] as const;

export type IngredientCategory = (typeof INGREDIENT_CATEGORIES)[number];

/** Rückfallkategorie, wenn keine andere passt oder keine Kategorie vorliegt. */
export const DEFAULT_CATEGORY: IngredientCategory = "Sonstiges";
