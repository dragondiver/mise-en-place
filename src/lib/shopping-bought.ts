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
// entries and purchases for meals taken off the plan cover nothing. Neither do
// rows ticked before recipeAmounts was stored.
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

/**
 * How much of a row is for which recipe: recipe id to g, ml or whole units. 0 if
 * the recipe names no amount. The parts can add up to more than the row, because
 * one garlic bulb may serve two recipes.
 */
export type RecipeAmounts = Record<string, number>;

export type BoughtRow = { name: string; amount: number; unit: string; recipeAmounts: RecipeAmounts };

/** Plan rows needed from `from` to `to`, both days included, by all recipes or only this one. */
export type NeedIn = (from: Date, to: Date, recipeId?: string) => NeedRow[];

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
 * What is still to buy, and for which recipes. Fully covered rows drop out, the
 * others keep the missing amount. `needOf` is what one of the recipes
 * `recipeIds` needs on the days of the list.
 */
export function subtractBought<T extends NeedRow>(
  needs: T[],
  bought: BoughtRow[],
  recipeIds: string[],
  needOf: (recipeId: string) => NeedRow[]
): (T & { recipeAmounts: RecipeAmounts })[] {
  const recipes = recipeIds.map((id) => ({ id, needs: needOf(id) }));
  const pool = bought.map((b) => ({ ...b, kind: unitKind(b.unit), parts: { ...b.recipeAmounts } }));

  return needs.flatMap((need) => {
    const kind = unitKind(need.unit);
    const rows = pool.filter((p) => isSameIngredientName(p.name, need.name));
    // Sprigs go into a bunch under its name, which may be the plural.
    const own = recipes
      .map(({ id, needs: all }) => ({
        id,
        rows: all.filter((n) => n.name === need.name || (n.fromSprigs && isSameIngredientName(n.name, need.name))),
      }))
      .filter((r) => r.rows.length > 0);

    if (need.amount <= 0 || need.fromSprigs) {
      // One packet of salt or one bunch is enough for all of them.
      const covered = own.some(({ id }) =>
        rows.some((p) => id in p.parts && (!need.fromSprigs || p.kind === kind || p.amount <= 0))
      );
      return covered ? [] : [{ ...need, recipeAmounts: Object.fromEntries(own.map(({ id }) => [id, inBase(need)])) }];
    }

    const used = new Map<(typeof pool)[number], number>();
    let free = 0;
    const recipeAmounts: RecipeAmounts = {};
    for (const { id, rows: ownRows } of own) {
      let missing = total(ownRows, kind);
      if (missing <= EPSILON) continue;
      if (rows.some((p) => p.amount <= 0 && id in p.parts)) {
        free += missing;
        continue;
      }
      for (const p of rows) {
        if (p.kind !== kind) continue;
        const part = Math.min(p.parts[id] ?? 0, missing);
        if (part <= 0) continue;
        p.parts[id] -= part;
        missing -= part;
        used.set(p, (used.get(p) ?? 0) + part);
      }
      if (missing > EPSILON) recipeAmounts[id] = missing;
    }
    // Garlic is rounded up to whole bulbs per recipe and again for the row. So a
    // bulb counts once, and nothing is listed when every recipe has its part.
    const covered = [...used].reduce((sum, [p, parts]) => sum + Math.min(parts, inBase(p)), free);
    const missing = Math.min(inBase(need) - covered, sumOf(recipeAmounts));
    return missing <= EPSILON ? [] : [{ ...need, ...fromBase(missing, need.unit), recipeAmounts }];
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
 * `until` is the last day a row was bought for. A row keeps the part that its
 * recipes from `newStart` to `until` still need; without them it goes.
 */
export function carryBought<T extends CarryRow>(
  rows: T[],
  oldStart: Date,
  newStart: Date,
  needIn: NeedIn
): T[] {
  const spanStart = oldStart < newStart ? oldStart : newStart;
  // Per ingredient, kind of unit and recipe, over all rows.
  type Account = { name: string; kind: string; id: string; bought: number; carried: number };
  const accounts: Account[] = [];
  const accountOf = (name: string, kind: string, id: string) => {
    let account = accounts.find((a) => a.id === id && a.kind === kind && isSameIngredientName(a.name, name));
    if (!account) accounts.push((account = { name, kind, id, bought: 0, carried: 0 }));
    return account;
  };

  // Bought for the nearest days is used up first.
  return [...rows].sort((a, b) => a.until.getTime() - b.until.getTime()).flatMap((row) => {
    const kind = unitKind(row.unit);
    const recipeAmounts: RecipeAmounts = {};
    for (const [id, part] of Object.entries(row.recipeAmounts)) {
      const account = accountOf(row.name, kind, id);
      // Counted even if the row itself goes: what has been cooked by now must
      // not use up what was bought for later days.
      account.bought += part;
      const need = (from: Date, to: Date) => needIn(from, to, id).filter((n) => isSameIngredientName(n.name, row.name));
      const ahead = row.until < newStart ? [] : need(newStart, row.until);
      if (ahead.length === 0) continue;
      if (part <= 0 || row.amount <= 0) {
        recipeAmounts[id] = part;
        continue;
      }
      // Enough for the whole span means enough for the rest of it. Asking that
      // first keeps rounding out: a bulb for two days is not used up on the first.
      const needAhead = total(ahead, kind);
      const enough = account.bought >= total(need(spanStart, row.until), kind) - EPSILON;
      const cooked = total(need(oldStart, addDays(newStart, -1)), kind);
      const left = enough ? needAhead : Math.min(needAhead, Math.max(0, account.bought - cooked));
      const rest = left - account.carried;
      if (rest <= EPSILON) continue;
      account.carried = left;
      recipeAmounts[id] = rest;
    }
    if (Object.keys(recipeAmounts).length === 0) return [];
    const parts = sumOf(recipeAmounts);
    const amount = parts > 0 ? fromBase(Math.min(parts, inBase(row)), row.unit) : {};
    return [{ ...row, ...amount, recipeAmounts }];
  });
}

function sumOf(parts: RecipeAmounts): number {
  return Object.values(parts).reduce((sum, n) => sum + n, 0);
}

/** Two open rows become one: each recipe keeps its part. */
export function addRecipeAmounts(a: RecipeAmounts, b: RecipeAmounts): RecipeAmounts {
  const sum = { ...a };
  for (const [id, part] of Object.entries(b)) sum[id] = (sum[id] ?? 0) + part;
  return sum;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function total(needs: NeedRow[], kind: string): number {
  return needs.filter((n) => unitKind(n.unit) === kind).reduce((sum, n) => sum + inBase(n), 0);
}
