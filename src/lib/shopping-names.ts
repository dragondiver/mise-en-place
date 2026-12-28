import { convertAndAggregate, type RawItem } from "./ingredient-aggregate";
import { combinedSpoonUnit, convertSpoon, isSpoonUnit } from "./spoon-units";
import { isSameIngredientName } from "./ingredient-match";
import { isSprigUnit, toUnitOrFallback, type Unit } from "./units";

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

/**
 * Wendet eine Zuordnung auf einen Handeintrag an (hinzugefügt oder beim
 * Aktualisieren umgehängt, #370). Wasser (skip) bleibt stehen, nur der Name
 * wechselt: Handwasser fällt nie weg. Salz und Pfeffer (noAmount) werden zu
 * Menge 0 in prise, damit sie auf die Zeile aus dem Rezept fallen, egal in
 * welcher Einheit sie ankamen. Zehen und Knollen werden zu ganzen Knollen
 * aufgerundet.
 */
export function applyMapping(
  mapping: Mapping,
  entry: { amount: number; unit: string }
): { name: string; amount: number; unit: string; category: string | null } {
  const name = mapping.shoppingName;
  const category = mapping.category;
  if (mapping.handling === "noAmount") return { name, amount: 0, unit: "prise", category };
  if (mapping.part && entry.unit === "stueck") {
    const wholes = mapping.part === "zehe" ? entry.amount / CLOVES_PER_BULB : entry.amount;
    return { name, amount: Math.ceil(wholes - EPSILON), unit: "stueck", category };
  }
  return { name, amount: entry.amount, unit: entry.unit, category };
}

export type MappedIngredient = { mapping: Mapping; amount: number; unit: string };

export type ListRow = {
  name: string;
  amount: number;
  unit: Unit;
  category: string | null;
  /** Das Bund steht nur für Zweige/Stiele (#425); wird nicht gespeichert. */
  fromSprigs?: true;
};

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

  const dropped = kept.filter((i) => noAmount.has(i.name));
  if (dropped.length > 0) {
    // Das Modell hat denselben Einkaufsnamen einmal als "ohne Menge" und einmal
    // als normale Zeile eingestuft; die Mengen entfallen (#382).
    console.warn(
      `[shopping-names] ${dropped.length} Zeile(n) verworfen, weil derselbe Einkaufsname als noAmount gilt: ` +
        [...new Set(dropped.map((i) => i.name))].join(", ")
    );
  }

  const counted = kept.filter((i) => !noAmount.has(i.name));
  const isSprig = (i: RawItem) => isSprigUnit(toUnitOrFallback(i.unit, "aggregateMapped"));
  const rows: ListRow[] = convertAndAggregate(foldSpoons(counted.filter((i) => !isSprig(i)))).map((r) =>
    r.unit === "stueck" && ceilNames.has(r.name)
      ? { ...r, amount: Math.ceil(r.amount - EPSILON) }
      : r
  );

  // Zweige und Stiele werden ein Bund, egal wie viele und aus wie vielen
  // Rezepten. Braucht ein Rezept ohnehin ein Bund, kommt nichts dazu (#425).
  for (const { name, category } of counted.filter(isSprig)) {
    const bund = rows.find((r) => r.unit === "bund" && r.amount > 0 && isSameIngredientName(r.name, name));
    if (bund) bund.category ??= category;
    else rows.push({ name, amount: 1, unit: "bund", category, fromSprigs: true });
  }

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
