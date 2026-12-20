import { convertAndAggregate, type RawItem } from "./ingredient-aggregate";
import { combinedSpoonUnit, convertSpoon, isSpoonUnit } from "./spoon-units";
import { toUnitOrFallback, type Unit } from "./units";

// Rein deterministischer Teil der Einkaufsliste (#370): Was das Modell über
// einen Rohnamen urteilt, steht in einer gespeicherten Zuordnung. Alles
// Rechnen (Zehen in Knollen, EL in ml, Aufrunden) passiert hier im Code.
//
// Client-safe: keine Server-Imports.

/** Zehen, die als eine Knolle gelten (Annahme aus #370). */
export const CLOVES_PER_BULB = 10;

// Aufrunden darf nie an Gleitkommastaub scheitern: 10 Zehen = genau 1 Knolle.
const EPSILON = 1e-6;

/** Schlüssel einer Zuordnung: Rohname ohne Groß-/Kleinschreibung und Mehrfach-Leerzeichen. */
export function mappingKey(rawName: string): string {
  return rawName.trim().replace(/\s+/g, " ").toLocaleLowerCase("de");
}

export const HANDLINGS = ["normal", "skip", "noAmount"] as const;
/** normal: zählen; skip: aus Rezepten nicht auf die Liste (Wasser); noAmount: einmal ohne Menge (Salz, Pfeffer). */
export type Handling = (typeof HANDLINGS)[number];

export const PARTS = ["zehe", "ganz"] as const;
/** zehe: Rohname zählt Zehen einer Knolle; ganz: Rohname zählt ganze Knollen. Beides wird zu Knollen, aufgerundet. */
export type Part = (typeof PARTS)[number];

export type Mapping = {
  shoppingName: string;
  // null: keine Kategorie bekannt, die gespeicherte der Zutat bleibt stehen (#195)
  category: string | null;
  handling: Handling;
  part: Part | null;
};

/** Rückfall, wenn keine Zuordnung vorliegt: der Rohname bleibt, wie er ist. */
export function identityMapping(rawName: string): Mapping {
  return { shoppingName: rawName, category: null, handling: "normal", part: null };
}

export type MappedIngredient = { mapping: Mapping; amount: number; unit: string };

export type ListRow = { name: string; amount: number; unit: Unit; category: string | null };

/**
 * Baut aus den zugeordneten Rezeptzutaten die Zeilen der Wochenplan-Liste.
 * Die Reihenfolge der Schritte ist Absicht: erst umrechnen (Zehen, Löffel),
 * dann summieren, erst zuletzt aufrunden. Rundet man früher, addieren sich
 * die Rundungen.
 */
export function aggregateMapped(items: MappedIngredient[]): ListRow[] {
  const noAmount = new Map<string, string | null>();
  const ceilNames = new Set<string>();
  const kept: RawItem[] = [];

  for (const { mapping, amount, unit } of items) {
    const name = mapping.shoppingName;
    if (mapping.handling === "skip") continue;
    if (mapping.handling === "noAmount") {
      noAmount.set(name, (noAmount.get(name) ?? null) || mapping.category);
      continue;
    }
    let value = amount;
    let rawUnit = unit;
    const known = toUnitOrFallback(unit, "aggregateMapped");
    if (mapping.part && known === "stueck") {
      if (mapping.part === "zehe") value = amount / CLOVES_PER_BULB;
      ceilNames.add(name);
      rawUnit = "stueck";
    }
    kept.push({ name, amount: value, unit: rawUnit, category: mapping.category });
  }

  const rows = convertAndAggregate(foldSpoons(kept.filter((i) => !noAmount.has(i.name)))).map((r) =>
    r.unit === "stueck" && ceilNames.has(r.name)
      ? { ...r, amount: Math.ceil(r.amount - EPSILON) }
      : r
  );

  for (const [name, category] of noAmount) {
    rows.push({ name, amount: 0, unit: "prise", category });
  }
  return rows;
}

// EL/TL/ml einer Zutat in eine Einheit bringen, bevor convertAndAggregate
// summiert. Dessen Verhalten bleibt für den Import-Dialog unverändert.
function foldSpoons(items: RawItem[]): RawItem[] {
  const byName = new Map<string, Unit[]>();
  for (const i of items) {
    const unit = toUnitOrFallback(i.unit, "foldSpoons");
    byName.set(i.name, [...(byName.get(i.name) ?? []), unit]);
  }

  return items.map((item) => {
    const unit = toUnitOrFallback(item.unit, "foldSpoons");
    if (!isSpoonUnit(unit) && unit !== "l") return item;
    const units = byName.get(item.name) ?? [];
    const hasVolume = units.some((u) => u === "ml" || u === "l");
    const spoons = units.filter(isSpoonUnit);
    if (unit === "l" || spoons.length === 0) return item;
    // Mit ml oder l in der Gruppe wird alles ml (l fasst convertAndAggregate selbst zu ml).
    const target = hasVolume ? "ml" : spoons.reduce((a, b) => combinedSpoonUnit(a, b));
    return { ...item, amount: convertSpoon(item.amount, unit, target), unit: target };
  });
}
