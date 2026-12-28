// Sprigs and stems become one bunch on the weekly list (#425).
import { describe, it, expect } from "vitest";
import { aggregateMapped, identityMapping } from "@/lib/shopping-names";

const item = (name: string, amount: number, unit: string) => ({ mapping: identityMapping(name), amount, unit });
const units = (rows: ReturnType<typeof aggregateMapped>) =>
  rows.map((r) => `${r.amount} ${r.unit} ${r.name}`);

describe("aggregateMapped with sprigs and stems", () => {
  it("turns any number of sprigs and stems into one bunch", () => {
    const rows = aggregateMapped([item("Thymian", 8, "zweig"), item("Thymian", 3, "stiel")]);
    expect(units(rows)).toEqual(["1 bund Thymian"]);
    expect(rows[0].fromSprigs).toBe(true);
  });

  it("counts singular and plural of one herb once", () => {
    expect(units(aggregateMapped([item("Zwiebel", 2, "stiel"), item("Zwiebeln", 2, "stiel")]))).toEqual([
      "1 bund Zwiebel",
    ]);
  });

  it("adds nothing to a bunch a recipe asks for", () => {
    const rows = aggregateMapped([item("Dill", 4, "zweig"), item("Dill", 2, "bund"), item("Dill", 1, "bund")]);
    expect(units(rows)).toEqual(["3 bund Dill"]);
    expect(rows[0].fromSprigs).toBeUndefined();
  });

  it("keeps lines in other units", () => {
    expect(units(aggregateMapped([item("Minze", 4, "zweig"), item("Minze", 10, "g")]))).toEqual([
      "10 g Minze",
      "1 bund Minze",
    ]);
  });
});
