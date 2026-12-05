/**
 * Anzeigename einer Kategorie. Der deutsche Wert aus INGREDIENT_CATEGORIES bleibt
 * überall der Schlüssel (DB, Validatoren, KI, API); übersetzt wird nur die Anzeige.
 * Unbekannte Werte (Altdaten, KI-Ausreißer) erscheinen unverändert.
 *
 * Client-safe: keine Server-Imports.
 */
export type CategoryTranslator = {
  (key: string): string;
  has: (key: string) => boolean;
};

export function categoryLabel(category: string, t: CategoryTranslator): string {
  if (!category) return category;
  try {
    return t.has(category) ? t(category) : category;
  } catch {
    return category;
  }
}
