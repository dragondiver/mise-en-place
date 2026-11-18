/**
 * Eine Definition von "proteinreich" (#208): EU-Regel, mind. 20 % der Energie
 * aus Eiweiß. Kochbuch-Filter und Tag `proteinreich` benutzen dieselbe Funktion.
 * Ohne Datenbankzugriff, damit auch Skripte sie importieren können.
 */
/** EU-Regel "hoher Eiweißgehalt": mind. 20 % der Energie aus Eiweiß (4 kcal/g). */
export const PROTEIN_RICH_MIN_ENERGY_SHARE = 0.2;
/** 1 / 0,20 als ganze Zahl, für den exakten Vergleich in `isProteinRich`. */
const PROTEIN_RICH_MIN_ENERGY_SHARE_RECIPROCAL = 5;
export type Tri = boolean | null;

export type NumLike = number | string | { toString(): string } | null | undefined;

/** In Hundertsteln als ganze Zahl, damit Grenzwerte mit Nachkommastellen exakt treffen (2,8 g * 4 = 11,2 ist als Float nicht gleich 56 * 0,2). */
export function toHundredths(v: NumLike): number | null {
  const n = toNum(v);
  return n === null ? null : Math.round(n * 100);
}

function toNum(v: NumLike): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

/** proteinPerServing * 4 / caloriesPerServing >= 0.20. Ohne Werte (oder 0 kcal): unbekannt. */
export function isProteinRich(protein: NumLike, calories: NumLike): Tri {
  const p = toHundredths(protein);
  const kcal = toHundredths(calories);
  if (p === null || kcal === null || kcal <= 0) return null;
  // p * 4 / kcal >= 0,20 <=> p * 4 * 5 >= kcal, ohne Division und ohne Float-Konstante.
  return p * 4 * PROTEIN_RICH_MIN_ENERGY_SHARE_RECIPROCAL >= kcal;
}

