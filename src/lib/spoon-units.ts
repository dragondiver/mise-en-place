import type { Unit } from "./units";

// EL, TL und ml derselben Zutat werden auf der Einkaufsliste zusammengezählt
// (1 EL = 15 ml, 1 TL = 5 ml, #370). Andere Einheiten bleiben getrennt, auch
// Liter: l und ml führt convertAndAggregate beim Bauen der Wochenplan-Zeilen
// zusammen, in der Liste selbst bleiben sie getrennte Zeilen wie bisher.
//
// Client-safe: keine Server-Imports.

export type SpoonUnit = "el" | "tl" | "ml";

const ML_PER: Record<SpoonUnit, number> = { el: 15, tl: 5, ml: 1 };

export function isSpoonUnit(unit: string): unit is SpoonUnit {
  return unit === "el" || unit === "tl" || unit === "ml";
}

/**
 * Die Einheit, in der zwei Mengen zusammengezählt werden: ml, sobald eine
 * Menge in ml dabei ist; nur EL und TL ergeben TL; gleiche Einheiten bleiben.
 * Gilt nur, wenn beide Einheiten SpoonUnits sind.
 */
export function combinedSpoonUnit(a: SpoonUnit, b: SpoonUnit): SpoonUnit {
  if (a === b) return a;
  if (a === "ml" || b === "ml") return "ml";
  return "tl";
}

export function convertSpoon(amount: number, from: SpoonUnit, to: SpoonUnit): number {
  if (from === to) return amount;
  return (amount * ML_PER[from]) / ML_PER[to];
}

/** Können beide Einheiten in einer Zeile stehen? */
export function sameUnitClass(a: string, b: string): boolean {
  return a === b || (isSpoonUnit(a) && isSpoonUnit(b));
}

export type UnitAmount = { amount: number; unit: Unit };
