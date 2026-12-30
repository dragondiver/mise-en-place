import { describe, it, expect } from "vitest";
import { boughtForRecipes, carryBought, subtractBought as subtract, type NeedIn, type NeedRow } from "@/lib/shopping-bought";

const row = (name: string, amount: number, unit: string) => ({ name, amount, unit });
const BASE: Record<string, number> = { kg: 1000, l: 1000, el: 15, tl: 5 };
const base = (r: { amount: number; unit: string }) => r.amount * (BASE[r.unit] ?? 1);
/** One recipe "r" that needs and bought everything. */
const subtractBought = (needs: NeedRow[], bought: ReturnType<typeof row>[]) =>
  subtract(needs, bought.map((b) => ({ ...b, recipeAmounts: { r: base(b) } })), ["r"], () => needs)
    .map(({ name, amount, unit }) => row(name, amount, unit));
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
  type Parts = Record<string, number>;
  const sum = (parts: Parts) => Object.values(parts).reduce((a, b) => a + b, 0);
  /** Tomatoes in g per recipe: what is on the plan, what each purchase was for. */
  const open = (plan: Parts, bought: Parts[], round = (n: number) => n) =>
    subtract(
      sum(plan) > 0 ? [row("Tomate", round(sum(plan)), "g")] : [],
      bought.map((parts) => ({ ...row("Tomaten", round(sum(parts)), "g"), recipeAmounts: Object.fromEntries(Object.entries(parts).map(([id, n]) => [id, round(n)])) })),
      Object.keys(plan),
      (id) => [row("Tomate", round(plan[id]), "g")]
    )[0] ?? { amount: 0, recipeAmounts: {} };

  it.each([
    ["more is needed: only the rest", { a: 900, b: 500 }, [{ a: 900 }], { b: 500 }],
    ["everything bought, in two goes", { a: 900, b: 500 }, [{ a: 900 }, { b: 500 }], {}],
    ["a is off the plan: b is listed in full", { b: 500 }, [{ a: 900 }], { b: 500 }],
    ["fewer servings: the surplus is not for b", { a: 400, b: 500 }, [{ a: 900 }], { b: 500 }],
    ["more servings", { a: 1200 }, [{ a: 900 }], { a: 300 }],
    ["a and c are off the plan, d is new", { b: 500, d: 500 }, [{ a: 500, b: 500 }, { c: 500 }], { d: 500 }],
    ["b is off the plan, a needs more", { a: 1400 }, [{ a: 900 }, { b: 500 }], { a: 500 }],
  ] as [string, Parts, Parts[], Parts][])("%s", (_, plan, bought, left) => {
    const { amount, recipeAmounts } = open(plan, bought);
    expect(recipeAmounts).toEqual(left);
    expect(amount).toBe(sum(left));
  });

  it("garlic: rounding up to whole bulbs neither hides a bulb nor asks for one twice", () => {
    expect(open({ a: 0.4, b: 0.3 }, [{ a: 0.4 }], Math.ceil).amount).toBe(0);
    expect(open({ a: 0.4, b: 0.3 }, [{ a: 0.4, b: 0.3 }], Math.ceil).amount).toBe(0);
    expect(open({ a: 0.4, b: 0.3, c: 0.9 }, [{ a: 0.4, b: 0.3 }], Math.ceil).amount).toBe(1);
    expect(open({ b: 0.3 }, [{ a: 0.4, b: 0.3 }], Math.ceil).amount).toBe(0);
  });

  it("without an amount only while its recipe is on the plan", () => {
    const need = [row("Salz", 0, "prise")];
    const salt = { ...row("Salz", 0, "prise"), recipeAmounts: { a: 0 } };
    expect(subtract(need, [salt], ["a", "b"], () => need)).toEqual([]);
    expect(subtract(need, [salt], ["b"], () => need)).toHaveLength(1);
    expect(subtract([row("Salz", 5, "g")], [salt], ["a"], () => [row("Salz", 5, "g")])).toEqual([]);
  });

  it("random weeks: every recipe is short of exactly what was not bought for it", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let week = 0; week < 300; week++) {
      const plan: Parts = {};
      const purchases: Parts[] = [];
      for (let step = 0; step < 12; step++) {
        const id = "abcd"[random(4)];
        if (random(3) === 0) delete plan[id];
        else plan[id] = 100 * (1 + random(9));
        const expected: Parts = {};
        for (const [r, need] of Object.entries(plan)) {
          const missing = need - purchases.reduce((n, p) => n + (p[r] ?? 0), 0);
          if (missing > 0) expected[r] = missing;
        }
        const { amount, recipeAmounts } = open(plan, purchases);
        expect(recipeAmounts).toEqual(expected);
        expect(amount).toBeCloseTo(sum(expected));
        if (random(2) === 0 && amount > 0) purchases.push(recipeAmounts);
      }
    }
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
  const planned = (meals: Meal[], round = (n: number) => n): NeedIn => (from, to, recipeId) => {
    const sums = new Map<string, NeedRow>();
    for (const [d, name, amount, unit, recipe = "r"] of meals) {
      if (recipeId && recipe !== recipeId) continue;
      if (day(d) < from || day(d) > to) continue;
      const known = sums.get(name);
      if (known) known.amount += amount;
      else sums.set(name, { name, amount, unit });
    }
    return [...sums.values()].map((n) => ({ ...n, amount: round(n.amount) }));
  };
  const bought = (name: string, amount: number, unit: string, until: string) => ({
    ...row(name, amount, unit), until: day(until), recipeAmounts: { r: base({ amount, unit }) },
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
    const eggs = { ...bought("Ei", 5, "stueck", "08"), recipeAmounts: { a: 2, b: 3 } };
    expect(carryBought([eggs], day("02"), day("04"), need)).toEqual([{ ...eggs, amount: 3, recipeAmounts: { b: 3 } }]);
  });

  it("a dropped meal does not fill up what another recipe needs more of", () => {
    const need = planned([["07", "Tomate", 500, "g", "b"]]);
    const rows: Parameters<typeof carryBought>[0] = [
      { ...bought("Tomate", 900, "g", "08"), recipeAmounts: { a: 900 } },
      { ...bought("Tomate", 300, "g", "08"), recipeAmounts: { b: 300 } },
    ];
    expect(carryBought(rows, day("02"), day("04"), need)).toEqual([rows[1]]);
  });

  it("thirds of a tablespoon leave no row with 0 ml", () => {
    const need = planned([["02", "Öl", 30, "ml"], ["07", "Öl", 20, "ml"]]);
    const rest = carry([bought("Öl", 4, "el", "08")], "04", need);
    expect(rest).toHaveLength(1);
    expect(subtractBought([row("Öl", 20, "ml")], rest)).toEqual([]);
  });
});
