/**
 * Zutaten-Reiter eines Rezepts mit Komponenten (#401). Die Komponenten sind
 * Kopien, keine Verweise auf `recipe.ingredients`, und die KI lässt dabei
 * Zutaten aus. Hier wird beim Anzeigen nachgerechnet, was in keinem Reiter
 * steht; so hilft es auch bei gespeicherten Rezepten. Kein React, keine Datenbank.
 */
import { toUnit } from "@/lib/units";

export type FlatIngredient = { amount: string; unit: string; ingredient: { name: string } };

export type TabIngredient = { name: string; amount?: number; unit?: string };

type ComponentLike = { ingredients: TabIngredient[] };

const nameKey = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");
const unitKey = (unit: string | undefined) => (unit ? (toUnit(unit) ?? unit.trim().toLowerCase()) : "");

/**
 * Die Zeilen der flachen Liste, die in keiner der Komponenten vorkommen, in
 * Rezeptreihenfolge. Verglichen wird der Name (Groß-/Kleinschreibung und
 * Leerzeichen egal). Dieselbe Zutat darf im Rezept zweimal stehen: Dann deckt
 * jeder Eintrag einer Komponente eine Zeile, außer die Komponenten nennen in
 * derselben Einheit zusammen schon die ganze Menge. An den Komponenten selbst
 * wird nichts gekürzt.
 */
export function otherIngredients<T extends FlatIngredient>(flat: T[], components: ComponentLike[]): T[] {
  const listed = new Map<string, TabIngredient[]>();
  for (const entry of components.flatMap((c) => c.ingredients)) {
    const key = nameKey(entry.name);
    listed.set(key, [...(listed.get(key) ?? []), entry]);
  }

  const rows = new Map<string, T[]>();
  for (const row of flat) {
    const key = nameKey(row.ingredient.name);
    rows.set(key, [...(rows.get(key) ?? []), row]);
  }

  const covered = new Set<T>();
  for (const [key, group] of rows) {
    const entries = listed.get(key) ?? [];
    if (entries.length >= group.length || (entries.length > 0 && sameTotal(group, entries))) {
      group.forEach((row) => covered.add(row));
      continue;
    }
    // Zuerst gleiche Menge und Einheit, dann gleiche Einheit, dann irgendeine Zeile.
    const open = [...entries];
    const matchers: Array<(row: T, e: TabIngredient) => boolean> = [
      (row, e) => unitKey(e.unit) === unitKey(row.unit) && e.amount === Number(row.amount),
      (row, e) => unitKey(e.unit) === unitKey(row.unit),
      () => true,
    ];
    for (const matches of matchers) {
      for (const row of group) {
        if (covered.has(row)) continue;
        const at = open.findIndex((e) => matches(row, e));
        if (at === -1) continue;
        open.splice(at, 1);
        covered.add(row);
      }
    }
  }
  return flat.filter((row) => !covered.has(row));
}

function sameTotal(rows: FlatIngredient[], entries: TabIngredient[]): boolean {
  const unit = unitKey(rows[0].unit);
  if (rows.some((r) => unitKey(r.unit) !== unit)) return false;
  if (entries.some((e) => unitKey(e.unit) !== unit || e.amount == null)) return false;
  const total = rows.reduce((sum, r) => sum + Number(r.amount), 0);
  return entries.reduce((sum, e) => sum + (e.amount ?? 0), 0) >= total - 1e-9;
}

/**
 * Die Reiter der Rezeptseite: die gespeicherten Komponenten und, wenn etwas
 * übrig ist, ein Reiter namens `othersName` mit den restlichen Zutaten.
 */
export function buildRecipeTabs<C extends ComponentLike & { name: string; emoji?: string; instructions: string[] }>(
  ingredients: FlatIngredient[],
  components: C[],
  othersName: string
): Array<{ name: string; emoji?: string; ingredients: TabIngredient[]; instructions: string[] }> {
  const others = otherIngredients(ingredients, components);
  if (others.length === 0) return components;
  return [
    ...components,
    {
      name: othersName,
      ingredients: others.map((r) => ({ name: r.ingredient.name, amount: Number(r.amount), unit: r.unit })),
      instructions: [],
    },
  ];
}
