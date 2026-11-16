import { isUnit, toUnitOrFallback, type Unit } from "./units";

// Client-safe (no Prisma): the pure unit conversion and aggregation, used by
// shopping.ts and by the import dialog.

export type ValidUnit = Unit;
export const isValidUnit = isUnit;

export type RawItem = {
  name: string;
  amount: number;
  unit: string;
  // null: keine Kategorie von der KI, die gespeicherte bleibt stehen (#195)
  category: string | null;
};

type UnitFamily = "weight" | "volume" | "discrete";

function getFamily(unit: ValidUnit): UnitFamily {
  if (unit === "g" || unit === "kg") return "weight";
  if (unit === "ml" || unit === "l") return "volume";
  return "discrete";
}

function toBase(amount: number, unit: ValidUnit): number {
  if (unit === "kg") return amount * 1000;
  if (unit === "l") return amount * 1000;
  return amount;
}

function fromBase(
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

export function convertAndAggregate(
  items: RawItem[]
): Array<{ name: string; amount: number; unit: ValidUnit; category: string | null }> {
  type Entry = {
    baseAmount: number;
    family: UnitFamily;
    discreteUnit: ValidUnit;
    category: string | null;
    name: string;
  };
  const map = new Map<string, Entry>();

  for (const item of items) {
    const unit: ValidUnit = toUnitOrFallback(item.unit, "convertAndAggregate");
    const family = getFamily(unit);
    // Weight and volume group by family (enables cross-unit merging);
    // discrete groups by specific unit so el and tl stay separate.
    const key =
      family === "discrete"
        ? `${item.name}::${unit}`
        : `${item.name}::${family}`;
    const base = toBase(item.amount, unit);
    const existing = map.get(key);
    if (existing) {
      existing.baseAmount += base;
      existing.category ??= item.category;
    } else {
      map.set(key, {
        baseAmount: base,
        family,
        discreteUnit: unit,
        category: item.category,
        name: item.name,
      });
    }
  }

  return [...map.values()].map(({ baseAmount, family, discreteUnit, category, name }) => {
    const { amount, unit } = fromBase(baseAmount, family, discreteUnit);
    return { name, amount, unit, category };
  });
}
