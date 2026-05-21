export const VALID_UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"] as const;
export type ValidUnit = typeof VALID_UNITS[number];

export const isValidUnit = (u: string): u is ValidUnit =>
  (VALID_UNITS as readonly string[]).includes(u);

export const UNIT_ALIASES: Record<string, string> = {
  stück: "stueck",
  stueck: "stueck",
  piece: "stueck",
  pieces: "stueck",
  stk: "stueck",
  tablespoon: "el",
  tablespoons: "el",
  tbsp: "el",
  essl: "el",
  esslöffel: "el",
  teaspoon: "tl",
  teaspoons: "tl",
  tsp: "tl",
  teelöffel: "tl",
  pinch: "prise",
  prise: "prise",
  bunch: "bund",
  bund: "bund",
  can: "dose",
  dose: "dose",
  package: "packung",
  pack: "packung",
  packung: "packung",
  gram: "g",
  gramm: "g",
  kilogram: "kg",
  kilogramm: "kg",
  milliliter: "ml",
  liter: "l",
};

export function normalizeUnit(u: string | undefined | null): ValidUnit {
  if (!u) return "stueck";
  const lower = u.toLowerCase().trim().replace(/\.$/, "");
  const mapped = UNIT_ALIASES[lower] ?? lower;
  return isValidUnit(mapped) ? mapped : "stueck";
}

export type UnitFamily = "weight" | "volume" | "discrete";

export function getUnitFamily(unit: ValidUnit): UnitFamily {
  if (unit === "g" || unit === "kg") return "weight";
  if (unit === "ml" || unit === "l") return "volume";
  return "discrete";
}

export function toBaseUnit(amount: number, unit: ValidUnit): number {
  if (unit === "kg") return amount * 1000;
  if (unit === "l") return amount * 1000;
  return amount;
}

export function fromBaseUnit(
  amount: number,
  family: UnitFamily,
  discreteUnit: ValidUnit
): { amount: number; unit: ValidUnit } {
  if (family === "weight") {
    return amount >= 1000
      ? { amount: amount / 1000, unit: "kg" }
      : { amount, unit: "g" };
  }
  if (family === "volume") {
    return amount >= 1000
      ? { amount: amount / 1000, unit: "l" }
      : { amount, unit: "ml" };
  }
  return { amount, unit: discreteUnit };
}
