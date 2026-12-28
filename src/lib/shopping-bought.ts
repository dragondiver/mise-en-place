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

/** Plan rows needed from `from` to `to`, both days included, by all recipes or only these. */
export type NeedIn = (from: Date, to: Date, recipeIds?: ReadonlySet<string>) => NeedRow[];

// In g, ml or whole units. Above what storing thirds of a tablespoon loses, far
// below anything the list could show.
const EPSILON = 1e-3;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long after its list a moved meal still finds its ingredients bought.
 * Later than that, the same recipe is more likely a new plan than a moved one.
 */
const MOVED_WITHIN_DAYS = 14;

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

export type CarryRow = BoughtRow & {
  /** Last day the row was bought for. */
  until: Date;
  /** The part of the amount that came from the plan, not added by hand. */
  planned: number;
  /** The recipes that part was for. Empty for rows added by hand. */
  recipeIds: string[];
};

/**
 * The bought rows a new list starting at `newStart` takes over from the old one.
 * `until` is the last day a row was bought for. A row keeps the part that
 * recipes from `newStart` to `until` still need; without such a recipe it goes.
 *
 * If the plan by now needs less than was bought for it, a meal was moved or
 * dropped. What is left over then covers the same recipes on a later day, and
 * no others: a dropped meal is over, and milk added by hand was for no recipe.
 */
export function carryBought<T extends CarryRow>(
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
  const cooked = need(oldStart, addDays(newStart, -1));
  const spanStart = oldStart < newStart ? oldStart : newStart;
  const named = (needs: NeedRow[], row: BoughtRow) => needs.filter((n) => isSameIngredientName(n.name, row.name));

  type Group = { name: string; kind: string; bought: number; carried: number; planned: number; recipeIds: Set<string>; last: T };
  const groups: Group[] = [];
  const groupOf = (row: T) => {
    const kind = unitKind(row.unit);
    let group = groups.find((g) => g.kind === kind && isSameIngredientName(g.name, row.name));
    if (!group) groups.push((group = { name: row.name, kind, bought: 0, carried: 0, planned: 0, recipeIds: new Set(), last: row }));
    return group;
  };
  const kept: T[] = [];

  // Bought for the nearest days is used up first.
  for (const row of [...rows].sort((a, b) => a.until.getTime() - b.until.getTime())) {
    // Counted even if the row itself goes: its recipes are among the cooked
    // ones, and those must not use up what was bought for later days.
    const group = groupOf(row);
    group.bought += inBase(row);
    group.planned += inBase({ amount: row.planned, unit: row.unit });
    for (const id of row.recipeIds) group.recipeIds.add(id);
    group.last = row;
    if (row.until < newStart) continue;

    const ahead = named(need(newStart, row.until), row);
    if (ahead.length === 0) continue;
    if (row.amount <= 0 || ahead.some((n) => n.amount <= 0)) {
      kept.push(row);
      continue;
    }

    // Enough for the whole span means enough for the rest of it. Asking that
    // first keeps rounding out: one garlic bulb for two recipes is not used up
    // by the first of them.
    const needAhead = total(ahead, group.kind);
    const enough = group.bought >= total(named(need(spanStart, row.until), row), group.kind) - EPSILON;
    const usedUp = total(named(cooked, row).filter((n) => !n.fromSprigs), group.kind);
    const left = enough ? needAhead : Math.min(needAhead, Math.max(0, group.bought - usedUp));

    const part = left - group.carried;
    if (part <= EPSILON) continue;
    group.carried = left;
    kept.push({ ...row, ...fromBase(part, row.unit) });
  }

  for (const { kind, planned, recipeIds, last } of groups) {
    if (recipeIds.size === 0) continue;
    // Meals between the end of the old list and today are cooked as well.
    const from = last.until < newStart ? newStart : addDays(last.until, 1);
    const end = addDays(last.until, MOVED_WITHIN_DAYS);
    if (from > end) continue;
    const span = named(need(spanStart, addDays(from, -1)), last);
    const after = named(needIn(from, end, recipeIds), last);
    // Rows without an amount (salt): left over once nothing in the span needs them.
    const noAmount = last.amount <= 0 && span.length === 0 && after.length > 0;
    const leftOver = Math.min(planned - total(span, kind), total(after, kind));
    if (!noAmount && leftOver <= EPSILON) continue;

    // Good up to the day by which the moved meals have used it.
    let until = from;
    while (until < end) {
      const covered = named(needIn(from, until, recipeIds), last);
      if (noAmount ? covered.length > 0 : total(covered, kind) >= leftOver - EPSILON) break;
      until = addDays(until, 1);
    }
    kept.push({ ...last, ...(noAmount ? {} : fromBase(leftOver, last.unit)), until });
  }
  return kept;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function total(needs: NeedRow[], kind: string): number {
  return needs.filter((n) => unitKind(n.unit) === kind).reduce((sum, n) => sum + inBase(n), 0);
}
