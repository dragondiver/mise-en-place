// The label of a unit next to an amount. Only units listed under `unitsPlural`
// in messages/*.json have a plural; every other unit keeps its one label.
// Unit pickers show the singular (`units`) and do not use this.
//
// Client-safe: no server imports.

export type UnitTranslator = {
  (key: string): string;
  has: (key: string) => boolean;
};

/** "ca. 1" and "1" are one; so is a missing amount, which names no count. */
function isSingular(amount: number | string | null | undefined): boolean {
  if (amount === null || amount === undefined || amount === "") return true;
  const value =
    typeof amount === "number"
      ? amount
      : Number(amount.replace(/^\s*(?:ca\.?|circa|etwa|ungefähr)\s*/i, "").replace(",", "."));
  // Amounts are shown with two decimals at most (format-amount).
  return Math.round(value * 100) === 100;
}

export function unitLabel(
  unit: string,
  amount: number | string | null | undefined,
  one: UnitTranslator,
  many: UnitTranslator
): string {
  if (!unit) return "";
  if (many.has(unit) && !isSingular(amount)) return many(unit);
  return one.has(unit) ? one(unit) : unit;
}
