import { toBase } from "./ingredient-aggregate";
import { isSameIngredientName } from "./ingredient-match";
import { convertSpoon, isSpoonUnit } from "./spoon-units";
import type { Unit } from "./units";

// What was ticked off on the shopping list counts as bought and is subtracted
// when the list is built again. It stays bought as long as the recipes it was
// bought for lie ahead; what has been cooked in the meantime is used up.
// Deleted rows leave no trace here: they come back.
//
// Amounts are compared within weight, within volume (including tbsp and tsp),
// and otherwise only in the same unit: "1 piece" says nothing about 900 g.
// A bought row without an amount covers its ingredient in any unit.
//
// Client-safe: no server imports.

export type NeedRow = {
  name: string;
  amount: number;
  unit: string;
  /** The bunch only stands for sprigs or stems (#425): any bought bunch covers it. */
  fromSprigs?: true;
};

export type BoughtRow = { name: string; amount: number; unit: string };

/** Plan rows needed from `from` to `to`, both days included. */
export type NeedIn = (from: Date, to: Date) => NeedRow[];

const EPSILON = 1e-6;
const DAY_MS = 24 * 60 * 60 * 1000;

function unitKind(unit: string): string {
  if (unit === "g" || unit === "kg") return "weight";
  if (unit === "l" || isSpoonUnit(unit)) return "volume";
  return unit;
}

/** g, ml, or the unit itself. */
function inBase(row: { amount: number; unit: string }): number {
  return isSpoonUnit(row.unit)
    ? convertSpoon(row.amount, row.unit, "ml")
    : toBase(row.amount, row.unit as Unit);
}

/** Back into the unit of the row; less than 1 kg or 1 l reads better as g or ml. */
function fromBase(base: number, unit: string): { amount: number; unit: string } {
  const clean = (n: number) => Number(n.toFixed(6));
  if (unit === "kg" || unit === "l") {
    return base < 1000
      ? { amount: clean(base), unit: unit === "kg" ? "g" : "ml" }
      : { amount: clean(base / 1000), unit };
  }
  return { amount: clean(isSpoonUnit(unit) ? convertSpoon(base, "ml", unit) : base), unit };
}

/** What is still to buy. Fully covered rows drop out, the others keep the missing amount. */
export function subtractBought<T extends NeedRow>(needs: T[], bought: BoughtRow[]): T[] {
  const pool = bought.map((b) => ({ ...b, kind: unitKind(b.unit), left: inBase(b) }));

  return needs.flatMap((need) => {
    const sameName = pool.filter((p) => isSameIngredientName(p.name, need.name));
    if (sameName.length === 0) return [need];
    if (need.amount <= 0 || sameName.some((p) => p.amount <= 0)) return [];

    const usable = sameName.filter((p) => p.kind === unitKind(need.unit) && p.left > EPSILON);
    if (usable.length === 0) return [need];
    if (need.fromSprigs) return [];

    let missing = inBase(need);
    for (const p of usable) {
      const used = Math.min(p.left, missing);
      p.left -= used;
      missing -= used;
    }
    return missing <= EPSILON ? [] : [{ ...need, ...fromBase(missing, need.unit) }];
  });
}

/**
 * The bought rows a new list starting at `newStart` takes over from the old one.
 * `until` is the last day a row was bought for. A row keeps the part that
 * recipes from `newStart` to `until` still need; without such a recipe it goes.
 */
export function carryBought<T extends BoughtRow & { until: Date }>(
  rows: T[],
  oldStart: Date,
  newStart: Date,
  needIn: NeedIn
): T[] {
  const answers = new Map<string, NeedRow[]>();
  const need = (from: Date, to: Date) => {
    const key = `${from.getTime()}-${to.getTime()}`;
    const answer = answers.get(key) ?? needIn(from, to);
    answers.set(key, answer);
    return answer;
  };
  const cooked = need(oldStart, new Date(newStart.getTime() - DAY_MS));
  const spanStart = oldStart < newStart ? oldStart : newStart;

  const groups: { name: string; kind: string; bought: number; carried: number }[] = [];
  const groupOf = (row: BoughtRow) => {
    const kind = unitKind(row.unit);
    let group = groups.find((g) => g.kind === kind && isSameIngredientName(g.name, row.name));
    if (!group) groups.push((group = { name: row.name, kind, bought: 0, carried: 0 }));
    return group;
  };
  const kept: T[] = [];

  // Bought for the nearest days is used up first.
  for (const row of [...rows].sort((a, b) => a.until.getTime() - b.until.getTime())) {
    // Counted even if the row itself goes: its recipes are among the cooked
    // ones, and those must not use up what was bought for later days.
    const group = groupOf(row);
    group.bought += inBase(row);
    if (row.until < newStart) continue;

    const ahead = need(newStart, row.until).filter((n) => isSameIngredientName(n.name, row.name));
    if (ahead.length === 0) continue;
    if (row.amount <= 0 || ahead.some((n) => n.amount <= 0)) {
      kept.push(row);
      continue;
    }

    const sum = (needs: NeedRow[]) =>
      needs
        .filter((n) => isSameIngredientName(n.name, row.name) && unitKind(n.unit) === group.kind)
        .reduce((total, n) => total + inBase(n), 0);

    // Enough for the whole span means enough for the rest of it. Asking that
    // first keeps rounding out: one garlic bulb for two recipes is not used up
    // by the first of them.
    const needAhead = sum(ahead);
    const enough = group.bought >= sum(need(spanStart, row.until)) - EPSILON;
    const left = enough
      ? needAhead
      : Math.min(needAhead, Math.max(0, group.bought - sum(cooked.filter((n) => !n.fromSprigs))));

    const part = left - group.carried;
    if (part <= EPSILON) continue;
    group.carried = left;
    kept.push({ ...row, ...fromBase(part, row.unit) });
  }
  return kept;
}
