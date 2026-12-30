import { describe, it, expect } from "vitest";
import { boughtForRecipes, carryBought, subtractBought as subtract, type NeedIn, type NeedRow } from "@/lib/shopping-bought";

const row = (name: string, amount: number, unit: string) => ({ name, amount, unit });
// Bought for any recipe, unless a test names them.
const subtractBought = <T extends NeedRow>(needs: T[], bought: ReturnType<typeof row>[]) =>
  subtract(needs, bought.map((b) => ({ ...b, recipeIds: [] })), () => []);
const day = (d: string) => new Date(`2026-03-${d}`);

describe("subtractBought", () => {
  it("drops what is covered and keeps what nobody bought", () => {
    expect(subtractBought([row("Tomate", 900, "g"), row("Ei", 10, "stueck")], [row("Tomaten", 900, "g")])).toEqual([
      row("Ei", 10, "stueck"),
    ]);
  });

  it("lists only the missing amount, across g and kg", () => {
    expect(subtractBought([row("Tomate", 1.4, "kg")], [row("Tomate", 900, "g")])).toEqual([row("Tomate", 500, "g")]);
  });

  it("adds up several purchases", () => {
    expect(subtractBought([row("Tomate", 1.4, "kg")], [row("Tomate", 900, "g"), row("Tomate", 500, "g")])).toEqual([]);
  });

  it("compares tbsp, tsp, ml and l", () => {
    expect(subtractBought([row("Öl", 100, "ml")], [row("Öl", 2, "el")])).toEqual([row("Öl", 70, "ml")]);
    expect(subtractBought([row("Öl", 3, "el")], [row("Öl", 1, "l")])).toEqual([]);
  });

  it("does not compare other units", () => {
    expect(subtractBought([row("Tomate", 900, "g")], [row("Tomate", 1, "stueck")])).toEqual([row("Tomate", 900, "g")]);
  });

  it("without an amount on either side, the name is enough", () => {
    expect(subtractBought([row("Salz", 0, "prise")], [row("Salz", 500, "g")])).toEqual([]);
    expect(subtractBought([row("Tomate", 900, "g")], [row("Tomate", 0, "stueck")])).toEqual([]);
  });

  it("does not spend one purchase twice", () => {
    expect(subtractBought([row("Ei", 6, "stueck"), row("Eier", 6, "stueck")], [row("Ei", 6, "stueck")])).toEqual([
      row("Eier", 6, "stueck"),
    ]);
  });

  it("leaves no floating point dust", () => {
    expect(subtractBought([row("Mehl", 1.1, "kg")], [row("Mehl", 0.6, "kg")])).toEqual([row("Mehl", 500, "g")]);
    expect(subtractBought([row("Mehl", 0.1 + 0.2, "stueck")], [row("Mehl", 0.3, "stueck")])).toEqual([]);
  });

  it("any bought bunch covers sprigs", () => {
    expect(subtractBought([{ ...row("Thymian", 1, "bund"), fromSprigs: true as const }], [row("Thymian", 0.5, "bund")])).toEqual([]);
  });
});

describe("subtractBought, by recipe", () => {
  /** Tomatoes in g per recipe on the plan. */
  const open = (plan: Record<string, number>, bought: [number, string[]][]) => {
    const need = (ids?: ReadonlySet<string>) => {
      const own = Object.entries(plan).filter(([id]) => !ids || ids.has(id));
      return own.length > 0 ? [row("Tomate", own.reduce((sum, [, g]) => sum + g, 0), "g")] : [];
    };
    return subtract(need(), bought.map(([g, recipeIds]) => ({ ...row("Tomaten", g, "g"), recipeIds })), need)
      .reduce((sum, n) => sum + n.amount, 0);
  };

  it.each([
    ["more is needed: only the rest", { a: 900, b: 500 }, [[900, ["a"]]], 500],
    ["everything bought, in two goes", { a: 900, b: 500 }, [[900, ["a"]], [500, ["a", "b"]]], 0],
    ["a is off the plan: b is listed in full", { b: 500 }, [[900, ["a"]]], 500],
    ["a is off the plan, b was bought too", { b: 500 }, [[900, ["a"]], [500, ["a", "b"]]], 0],
    ["fewer servings: the surplus is not for b", { a: 400, b: 500 }, [[900, ["a"]]], 500],
    ["two purchases for a do not count for b", { a: 900, b: 500 }, [[900, ["a"]], [900, ["a"]]], 500],
    ["more servings", { a: 1200 }, [[900, ["a"]]], 300],
  ] as [string, Record<string, number>, [number, string[]][], number][])("%s", (_, plan, bought, left) => {
    expect(open(plan, bought)).toBe(left);
  });

  it("without an amount only while its recipe is on the plan", () => {
    const salt = { ...row("Salz", 0, "prise"), recipeIds: ["a"] };
    expect(subtract([row("Salz", 0, "prise")], [salt], () => [row("Salz", 0, "prise")])).toEqual([]);
    expect(subtract([row("Salz", 0, "prise")], [salt], () => [])).toHaveLength(1);
  });
});

describe("boughtForRecipes", () => {
  it("leaves out what was added by hand", () => {
    expect(boughtForRecipes({ amount: 2, manualAmount: 0, isManual: true })).toBeNull();
    expect(boughtForRecipes({ amount: 2.5, manualAmount: 2, isManual: false })).toBe(0.5);
    expect(boughtForRecipes({ amount: 1, manualAmount: 1, isManual: false })).toBe(1);
  });
});

describe("carryBought", () => {
  // A plan: needs per day, summed up over the days asked for.
  // The recipe is "r" unless the meal names another one.
  type Meal = [string, string, number, string, string?];
  const planned = (meals: Meal[], round = (n: number) => n): NeedIn => (from, to, recipeIds) => {
    const sums = new Map<string, NeedRow>();
    for (const [d, name, amount, unit, recipe = "r"] of meals) {
      if (recipeIds && !recipeIds.has(recipe)) continue;
      if (day(d) < from || day(d) > to) continue;
      const known = sums.get(name);
      if (known) known.amount += amount;
      else sums.set(name, { name, amount, unit });
    }
    return [...sums.values()].map((n) => ({ ...n, amount: round(n.amount) }));
  };
  const bought = (name: string, amount: number, unit: string, until: string) => ({
    ...row(name, amount, unit), until: day(until), recipeIds: ["r"],
  });
  const carry = (rows: ReturnType<typeof bought>[], from: string, need: ReturnType<typeof planned>) =>
    carryBought(rows, day("02"), day(from), need).map((r) => ({ ...row(r.name, r.amount, r.unit), until: r.until }));
  const left = (name: string, amount: number, unit: string, until: string) => ({ ...row(name, amount, unit), until: day(until) });

  it("keeps what recipes ahead need, takes off what has been cooked", () => {
    const need = planned([["02", "Milch", 500, "ml"], ["07", "Milch", 300, "ml"]]);
    expect(carry([bought("Milch", 800, "ml", "08")], "04", need)).toEqual([left("Milch", 300, "ml", "08")]);
  });

  it("drops it once every recipe is over, even if a later one needs the same", () => {
    const need = planned([["07", "Milch", 300, "ml"], ["10", "Milch", 300, "ml"]]);
    expect(carry([bought("Milch", 0, "stueck", "08")], "09", need)).toEqual([]);
    expect(carry([bought("Milch", 300, "ml", "08")], "08", need)).toEqual([]);
    expect(carry([bought("Milch", 300, "ml", "08")], "09", need)).toEqual([]);
  });

  it("rounding: one garlic bulb for two recipes is not used up by the first", () => {
    const need = planned([["02", "Knoblauch", 0.4, "stueck"], ["07", "Knoblauch", 0.3, "stueck"]], Math.ceil);
    expect(carry([bought("Knoblauch", 1, "stueck", "08")], "04", need)).toHaveLength(1);
  });

  it("two purchases for different days: the nearer one is used up first", () => {
    const need = planned([["03", "Ei", 4, "stueck"], ["10", "Ei", 6, "stueck"]]);
    const rows = [bought("Ei", 6, "stueck", "12"), bought("Ei", 4, "stueck", "05")];
    expect(carry(rows, "06", need)).toEqual([left("Ei", 6, "stueck", "12")]);
    expect(carry(rows, "04", need)).toEqual([left("Ei", 6, "stueck", "12")]);
  });

  it("without a recipe ahead nothing stays", () => {
    expect(carry([bought("Kaffee", 1, "packung", "08")], "02", planned([]))).toEqual([]);
  });

  it("rows without an amount stay as long as a recipe needs the ingredient", () => {
    const need = planned([["05", "Salz", 0, "prise"]]);
    const salt = bought("Salz", 0, "prise", "08");
    expect(carry([salt], "05", need)).toEqual([left("Salz", 0, "prise", "08")]);
    expect(carry([salt], "06", need)).toEqual([]);
  });

  it("a meal after the days it was bought for is a new one", () => {
    const need = planned([["10", "Tomate", 900, "g"]]);
    expect(carry([bought("Tomate", 900, "g", "08")], "04", need)).toEqual([]);
  });

  it("a dropped meal does not count for another recipe, not even in the same week", () => {
    const need = planned([["07", "Tomate", 900, "g", "other"]]);
    expect(carry([bought("Tomate", 900, "g", "08")], "04", need)).toEqual([]);
  });

  it("the next list no longer knows recipes that have been cooked", () => {
    const need = planned([["02", "Ei", 2, "stueck", "a"], ["07", "Ei", 3, "stueck", "b"]]);
    const eggs = { ...bought("Ei", 5, "stueck", "08"), recipeIds: ["a", "b"] };
    expect(carryBought([eggs], day("02"), day("04"), need)).toEqual([{ ...eggs, amount: 3, recipeIds: ["b"] }]);
  });

  it("thirds of a tablespoon leave no row with 0 ml", () => {
    const need = planned([["02", "Öl", 30, "ml"], ["07", "Öl", 20, "ml"]]);
    const rest = carry([bought("Öl", 4, "el", "08")], "04", need);
    expect(rest).toHaveLength(1);
    expect(subtractBought([row("Öl", 20, "ml")], rest)).toEqual([]);
  });
});
