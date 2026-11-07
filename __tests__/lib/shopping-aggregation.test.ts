import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { convertAndAggregate } from "@/lib/shopping";

describe("convertAndAggregate", () => {
  it("counts Handvoll on its own, never converted into grams (#160)", () => {
    const result = convertAndAggregate([
      { name: "Parmesan", amount: 2, unit: "handvoll", category: "Käse" },
      { name: "Parmesan", amount: 1, unit: "handvoll", category: "Käse" },
      { name: "Parmesan", amount: 100, unit: "g", category: "Käse" },
    ]);
    expect(result).toHaveLength(2);
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Parmesan", amount: 3, unit: "handvoll" }),
      expect.objectContaining({ name: "Parmesan", amount: 100, unit: "g" }),
    ]));
  });

  it("sums same unit: 100g + 500g = 600g", () => {
    const result = convertAndAggregate([
      { name: "Mehl", amount: 100, unit: "g", category: "Nudeln, Reis & Getreide" },
      { name: "Mehl", amount: 500, unit: "g", category: "Nudeln, Reis & Getreide" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Mehl", amount: 600, unit: "g" });
  });

  it("cross-unit weight: 100g + 0.5kg = 600g (stays g, below 1000g threshold)", () => {
    const result = convertAndAggregate([
      { name: "Mehl", amount: 100, unit: "g", category: "Nudeln, Reis & Getreide" },
      { name: "Mehl", amount: 0.5, unit: "kg", category: "Nudeln, Reis & Getreide" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Mehl", amount: 600, unit: "g" });
  });

  it("cross-unit volume: 200ml + 1l = 1.2l (upgrades to l)", () => {
    const result = convertAndAggregate([
      { name: "Milch", amount: 200, unit: "ml", category: "Milchprodukte & Eier" },
      { name: "Milch", amount: 1, unit: "l", category: "Milchprodukte & Eier" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Milch", amount: 1.2, unit: "l" });
  });

  it("weight threshold: 999g stays g, 1000g upgrades to 1kg, 1001g to 1.001kg", () => {
    const r999 = convertAndAggregate([{ name: "X", amount: 999, unit: "g", category: "S" }]);
    expect(r999[0]).toMatchObject({ amount: 999, unit: "g" });

    const r1000 = convertAndAggregate([{ name: "X", amount: 1000, unit: "g", category: "S" }]);
    expect(r1000[0]).toMatchObject({ amount: 1, unit: "kg" });

    const r1001 = convertAndAggregate([{ name: "X", amount: 1001, unit: "g", category: "S" }]);
    expect(r1001[0]).toMatchObject({ amount: 1.001, unit: "kg" });
  });

  it("sums discrete: 3 stueck + 2 stueck = 5 stueck", () => {
    const result = convertAndAggregate([
      { name: "Tomate", amount: 3, unit: "stueck", category: "Obst & Gemüse" },
      { name: "Tomate", amount: 2, unit: "stueck", category: "Obst & Gemüse" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Tomate", amount: 5, unit: "stueck" });
  });

  it("incompatible families: 200g and 3 stueck of same name → two rows", () => {
    const result = convertAndAggregate([
      { name: "Mehl", amount: 200, unit: "g", category: "Nudeln, Reis & Getreide" },
      { name: "Mehl", amount: 3, unit: "stueck", category: "Nudeln, Reis & Getreide" },
    ]);
    expect(result).toHaveLength(2);
  });

  it("alias unit is recognised by toUnit (#177)", () => {
    const result = convertAndAggregate([
      { name: "Sahne", amount: 1, unit: "Packung", category: "Milchprodukte & Eier" },
    ]);
    expect(result[0]).toMatchObject({ unit: "packung" });
  });

  it("unknown unit falls back to stueck — item NOT dropped", () => {
    const result = convertAndAggregate([
      { name: "Sahne", amount: 1, unit: "Glas", category: "Milchprodukte & Eier" },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: "Sahne", amount: 1, unit: "stueck" });
  });

  it("returns empty array for empty input", () => {
    expect(convertAndAggregate([])).toHaveLength(0);
  });
});
