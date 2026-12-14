/**
 * Nährwerte pro Portion für die Küchen-Display-Übersicht (#321).
 * Rundung wie auf der normalen Rezeptseite: kcal ganzzahlig mit "~", Gramm mit einer Nachkommastelle.
 * Die Werte kommen aus der API als Decimal-Strings; null, leer oder keine Zahl heißt "fehlt".
 */
export type KdNutritionInput = {
  caloriesPerServing?: string | number | null;
  proteinPerServing?: string | number | null;
  fatPerServing?: string | number | null;
  saturatedFatPerServing?: string | number | null;
  carbsPerServing?: string | number | null;
  sugarPerServing?: string | number | null;
  fiberPerServing?: string | number | null;
};

/** Schlüssel im Namensraum "recipe" der Übersetzungen, dieselben wie auf der Rezeptseite. */
export type KdNutritionKey =
  | "nutritionCalories"
  | "nutritionProtein"
  | "nutritionFat"
  | "nutritionSaturatedFat"
  | "nutritionCarbs"
  | "nutritionSugar"
  | "nutritionFiber";

export type KdNutritionItem = { key: KdNutritionKey; value: string; kcal: boolean };

const FIELDS: { field: keyof KdNutritionInput; key: KdNutritionKey }[] = [
  { field: "caloriesPerServing", key: "nutritionCalories" },
  { field: "proteinPerServing", key: "nutritionProtein" },
  { field: "fatPerServing", key: "nutritionFat" },
  { field: "saturatedFatPerServing", key: "nutritionSaturatedFat" },
  { field: "carbsPerServing", key: "nutritionCarbs" },
  { field: "sugarPerServing", key: "nutritionSugar" },
  { field: "fiberPerServing", key: "nutritionFiber" },
];

function toNumber(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Vorhandene Werte in fester Reihenfolge; leere Liste, wenn keiner da ist. */
export function kdNutritionItems(recipe: KdNutritionInput): KdNutritionItem[] {
  const items: KdNutritionItem[] = [];
  for (const { field, key } of FIELDS) {
    const n = toNumber(recipe[field]);
    if (n === null) continue;
    const kcal = key === "nutritionCalories";
    items.push({ key, kcal, value: kcal ? `~${Math.round(n)}` : `${n.toFixed(1)} g` });
  }
  return items;
}
