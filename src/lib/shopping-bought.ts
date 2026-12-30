import { toBase } from "./ingredient-aggregate";
import { isSameIngredientName } from "./ingredient-match";
import { convertSpoon, isSpoonUnit } from "./spoon-units";
import type { Unit } from "./units";

// What was ticked off on the shopping list counts as bought and is subtracted
// when the list is built again. It stays bought as long as the recipes it was
// bought for lie ahead; what has been cooked in the meantime is used up.
// Deleted rows leave no trace here: they come back.
//
// Only what was bought for a recipe is subtracted, and only from that recipe:
// not every meal is planned, so nobody knows what became of the rest. Hand
// entries and purchases for meals taken off the plan cover nothing.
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

export type BoughtRow = {
  name: string;
  amount: number;
  unit: string;
  /** The recipes it was bought for. Empty (rows from before this was stored): any recipe. */
  recipeIds: string[];
};

/** Plan rows needed from `from` to `to`, both days included, by all recipes or only these. */
export type NeedIn = (from: Date, to: Date, recipeIds?: ReadonlySet<string>) => NeedRow[];

// In g, ml or whole units. Above what storing thirds of a tablespoon loses, far
// below anything the list could show.
const EPSILON = 1e-3;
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

/**
 * What is still to buy. Fully covered rows drop out, the others keep the missing
 * amount. `needOf` is the need of single recipes on the days of the list.
 */
export function subtractBought<T extends NeedRow>(
  needs: T[],
  bought: BoughtRow[],
  needOf: (recipeIds: ReadonlySet<string>) => NeedRow[]
): T[] {
  const pool = bought
    .map((b) => {
      const ids = new Set(b.recipeIds);
      return { ...b, ids, kind: unitKind(b.unit), left: inBase(b), used: 0, needs: ids.size > 0 ? needOf(ids) : needs };
    })
    // Bought for one recipe first, so that what was bought for several stays for the others.
    .sort((a, b) => (a.ids.size || Infinity) - (b.ids.size || Infinity));

  return needs.flatMap((need) => {
    const own = (p: { needs: NeedRow[] }) => p.needs.filter((n) => isSameIngredientName(n.name, need.name));
    const sameName = pool.filter((p) => isSameIngredientName(p.name, need.name) && own(p).length > 0);
    if (sameName.length === 0) return [need];
    if (need.amount <= 0 || sameName.some((p) => p.amount <= 0)) return [];

    const usable = sameName.filter((p) => p.kind === unitKind(need.unit) && p.left > EPSILON);
    if (usable.length === 0) return [need];
    if (need.fromSprigs) return [];

    let missing = inBase(need);
    for (const p of usable) {
      // Not more than its recipes need, minus what other purchases already gave them.
      const given = usable
        .filter((o) => p.ids.size === 0 || (o.ids.size > 0 && [...o.ids].every((id) => p.ids.has(id))))
        .reduce((sum, o) => sum + o.used, 0);
      const used = Math.max(0, Math.min(p.left, missing, total(own(p), p.kind) - given));
      p.left -= used;
      p.used += used;
      missing -= used;
    }
    return missing <= EPSILON ? [] : [{ ...need, ...fromBase(missing, need.unit) }];
  });
}

/**
 * The part of a ticked row that was bought for recipes; null if there is none.
 * A plan row can consist of a hand entry alone in numbers: salt without an
 * amount that took over "1 bunch", or a bunch that also stands for sprigs. It
 * was still on the list for a recipe, so its amount counts.
 */
export function boughtForRecipes(row: { amount: number; manualAmount: number; isManual: boolean }): number | null {
  if (row.isManual) return null;
  const planned = row.amount - row.manualAmount;
  return planned > EPSILON ? planned : row.amount;
}

export type CarryRow = BoughtRow & {
  /** Last day the row was bought for. */
  until: Date;
};

/**
 * The bought rows a new list starting at `newStart` takes over from the old one.
 * `until` is the last day a row was bought for. A row keeps the part that
 * its recipes from `newStart` to `until` still need; without them it goes.
 */
export function carryBought<T extends CarryRow>(
  rows: T[],
  oldStart: Date,
  newStart: Date,
  needIn: NeedIn
): T[] {
  const spanStart = oldStart < newStart ? oldStart : newStart;

  type Group = { name: string; kind: string; rows: T[]; ids: Set<string> | undefined };
  const groups: Group[] = [];
  // Bought for the nearest days is used up first.
  for (const row of [...rows].sort((a, b) => a.until.getTime() - b.until.getTime())) {
    const kind = unitKind(row.unit);
    let group = groups.find((g) => g.kind === kind && isSameIngredientName(g.name, row.name));
    if (!group) groups.push((group = { name: row.name, kind, rows: [], ids: new Set() }));
    group.rows.push(row);
    if (row.recipeIds.length === 0) group.ids = undefined;
    for (const id of row.recipeIds) group.ids?.add(id);
  }

  const kept: T[] = [];
  for (const { name, kind, rows: groupRows, ids } of groups) {
    const need = (from: Date, to: Date, of = ids) => needIn(from, to, of).filter((n) => isSameIngredientName(n.name, name));
    const cooked = need(oldStart, addDays(newStart, -1));
    let bought = 0;
    let carried = 0;

    for (const row of groupRows) {
      // Counted even if the row itself goes: its recipes are among the cooked
      // ones, and those must not use up what was bought for later days.
      bought += inBase(row);
      if (row.until < newStart) continue;

      const ahead = need(newStart, row.until);
      if (ahead.length === 0) continue;
      const recipeIds = [...(ids ?? [])].filter((id) => need(newStart, row.until, new Set([id])).length > 0);
      if (row.amount <= 0 || ahead.some((n) => n.amount <= 0)) {
        kept.push({ ...row, recipeIds });
        continue;
      }

      // Enough for the whole span means enough for the rest of it. Asking that
      // first keeps rounding out: one garlic bulb for two recipes is not used up
      // by the first of them.
      const needAhead = total(ahead, kind);
      const enough = bought >= total(need(spanStart, row.until), kind) - EPSILON;
      const usedUp = total(cooked.filter((n) => !n.fromSprigs), kind);
      const left = enough ? needAhead : Math.min(needAhead, Math.max(0, bought - usedUp));

      const part = left - carried;
      if (part <= EPSILON) continue;
      carried = left;
      kept.push({ ...row, ...fromBase(part, row.unit), recipeIds });
    }
  }
  return kept;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function total(needs: NeedRow[], kind: string): number {
  return needs.filter((n) => unitKind(n.unit) === kind).reduce((sum, n) => sum + inBase(n), 0);
}
