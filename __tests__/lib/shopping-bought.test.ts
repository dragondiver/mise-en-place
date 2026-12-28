import { describe, it, expect } from "vitest";
import { carryBought, subtractBought, type NeedRow } from "@/lib/shopping-bought";

const row = (name: string, amount: number, unit: string) => ({ name, amount, unit });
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

describe("carryBought", () => {
  // A plan: needs per day, summed up over the days asked for.
  const planned = (meals: [string, string, number, string][], round = (n: number) => n) => (from: Date, to: Date) => {
    const sums = new Map<string, NeedRow>();
    for (const [d, name, amount, unit] of meals) {
      if (day(d) < from || day(d) > to) continue;
      const known = sums.get(name);
      if (known) known.amount += amount;
      else sums.set(name, { name, amount, unit });
    }
    return [...sums.values()].map((n) => ({ ...n, amount: round(n.amount) }));
  };
  const bought = (name: string, amount: number, unit: string, until: string) => ({ ...row(name, amount, unit), until: day(until) });

  it("keeps what recipes ahead need, takes off what has been cooked", () => {
    const need = planned([["02", "Milch", 500, "ml"], ["07", "Milch", 300, "ml"]]);
    expect(carryBought([bought("Milch", 800, "ml", "08")], day("02"), day("04"), need)).toEqual([
      bought("Milch", 300, "ml", "08"),
    ]);
  });

  it("drops it once every recipe is over, even if a later one needs the same", () => {
    const need = planned([["07", "Milch", 300, "ml"], ["10", "Milch", 300, "ml"]]);
    expect(carryBought([bought("Milch", 300, "ml", "08")], day("02"), day("08"), need)).toEqual([]);
    expect(carryBought([bought("Milch", 300, "ml", "08")], day("02"), day("09"), need)).toEqual([]);
  });

  it("rounding: one garlic bulb for two recipes is not used up by the first", () => {
    const need = planned([["02", "Knoblauch", 0.4, "stueck"], ["07", "Knoblauch", 0.3, "stueck"]], Math.ceil);
    expect(carryBought([bought("Knoblauch", 1, "stueck", "08")], day("02"), day("04"), need)).toHaveLength(1);
  });

  it("two purchases for different days: the nearer one is used up first", () => {
    const need = planned([["03", "Ei", 4, "stueck"], ["10", "Ei", 6, "stueck"]]);
    const rows = [bought("Ei", 6, "stueck", "12"), bought("Ei", 4, "stueck", "05")];
    expect(carryBought(rows, day("02"), day("06"), need)).toEqual([bought("Ei", 6, "stueck", "12")]);
    expect(carryBought(rows, day("02"), day("04"), need)).toEqual([bought("Ei", 6, "stueck", "12")]);
  });

  it("without a recipe ahead nothing stays, whatever was added by hand", () => {
    expect(carryBought([bought("Kaffee", 1, "packung", "08")], day("02"), day("02"), planned([]))).toEqual([]);
  });

  it("rows without an amount stay as long as a recipe needs the ingredient", () => {
    const need = planned([["05", "Salz", 0, "prise"]]);
    const salt = bought("Salz", 0, "prise", "08");
    expect(carryBought([salt], day("02"), day("05"), need)).toEqual([salt]);
    expect(carryBought([salt], day("02"), day("06"), need)).toEqual([]);
  });
});
