import { describe, it, expect, vi } from "vitest";
import {
  aggregateMapped,
  applyMapping,
  identityMapping,
  mappingKey,
  type Mapping,
  type MappedIngredient,
} from "@/lib/shopping-names";
import { combinedSpoonUnit, convertSpoon, sameUnitClass } from "@/lib/spoon-units";

const m = (shoppingName: string, extra: Partial<Mapping> = {}): Mapping => ({
  shoppingName,
  category: null,
  handling: "normal",
  part: null,
  ...extra,
});
const item = (mapping: Mapping, amount: number, unit: string): MappedIngredient => ({ mapping, amount, unit });
const byName = (rows: ReturnType<typeof aggregateMapped>) =>
  Object.fromEntries(rows.map((r) => [`${r.name}/${r.unit}`, r.amount]));

describe("mappingKey", () => {
  it("ignoriert Groß-/Kleinschreibung und Mehrfach-Leerzeichen", () => {
    expect(mappingKey("Frisches  Koriandergrün, grob gehackt")).toBe(mappingKey(" frisches Koriandergrün, grob gehackt"));
  });
});

describe("aggregateMapped (#370)", () => {
  it("Olivenöl: 2 EL + 2 EL + 60 ml = 120 ml", () => {
    const oel = m("Olivenöl");
    const rows = aggregateMapped([item(oel, 2, "el"), item(oel, 2, "el"), item(oel, 60, "ml")]);
    expect(rows).toEqual([{ name: "Olivenöl", amount: 120, unit: "ml", category: null }]);
  });

  it("nur EL und TL ergibt TL: 1 EL + 1 TL = 4 TL", () => {
    const rows = aggregateMapped([item(m("Honig"), 1, "el"), item(m("Honig"), 1, "tl")]);
    expect(rows).toEqual([{ name: "Honig", amount: 4, unit: "tl", category: null }]);
  });

  it("nur EL bleibt EL", () => {
    expect(aggregateMapped([item(m("Honig"), 1, "el"), item(m("Honig"), 2, "el")])).toEqual([
      { name: "Honig", amount: 3, unit: "el", category: null },
    ]);
  });

  it("l und ml bleiben wie bisher in einer Gruppe: 1 EL + 1 l = 1,015 l", () => {
    const rows = aggregateMapped([item(m("Milch"), 1, "el"), item(m("Milch"), 1, "l")]);
    expect(rows).toHaveLength(1);
    expect(rows[0].unit).toBe("l");
    expect(rows[0].amount).toBeCloseTo(1.015);
  });

  it("Knoblauch: 8 Zehen + 1,33 Knollen = 3 Knollen", () => {
    const rows = aggregateMapped([
      item(m("Knoblauchknolle", { part: "zehe" }), 8, "stueck"),
      item(m("Knoblauchknolle", { part: "ganz" }), 1.33, "stueck"),
    ]);
    expect(rows).toEqual([{ name: "Knoblauchknolle", amount: 3, unit: "stueck", category: null }]);
  });

  it("10 Zehen sind genau eine Knolle, nicht zwei", () => {
    const rows = aggregateMapped([item(m("Knoblauchknolle", { part: "zehe" }), 10, "stueck")]);
    expect(rows[0].amount).toBe(1);
  });

  it("rundet erst nach dem Zusammenführen: 3 × 4 Zehen = 2 Knollen, nicht 3", () => {
    const k = m("Knoblauchknolle", { part: "zehe" });
    expect(aggregateMapped([item(k, 4, "stueck"), item(k, 4, "stueck"), item(k, 4, "stueck")])[0].amount).toBe(2);
  });

  it("Butter 1× und 150 g bleiben zwei Zeilen", () => {
    const b = m("Butter");
    const rows = aggregateMapped([item(b, 1, "stueck"), item(b, 150, "g")]);
    expect(byName(rows)).toEqual({ "Butter/stueck": 1, "Butter/g": 150 });
  });

  it("Wasser aus Rezepten fällt weg", () => {
    const rows = aggregateMapped([
      item(m("Wasser", { handling: "skip" }), 500, "ml"),
      item(m("Wasser", { handling: "skip" }), 1, "l"),
      item(m("Reis"), 200, "g"),
    ]);
    expect(rows.map((r) => r.name)).toEqual(["Reis"]);
  });

  it("warnt, wenn normale Zeilen wegen eines gleichnamigen noAmount-Eintrags verworfen werden (#382)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rows = aggregateMapped([
      item(m("Salz", { handling: "noAmount" }), 1, "prise"),
      item(m("Salz"), 5, "g"),
      item(m("Reis"), 100, "g"),
    ]);
    expect(rows.map((r) => r.name)).toEqual(["Reis", "Salz"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("Salz");
    warn.mockClear();
    aggregateMapped([item(m("Reis"), 100, "g")]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("Salz und Pfeffer stehen je einmal ohne Menge da, Meersalz zählt als Salz", () => {
    const salz = m("Salz", { handling: "noAmount", category: "Gewürze & Kräuter" });
    const pfeffer = m("Pfeffer", { handling: "noAmount" });
    const rows = aggregateMapped([
      item(salz, 0.67, "prise"),
      item(salz, 1, "tl"),
      item(pfeffer, 2, "prise"),
      item(pfeffer, 1, "prise"),
      item(pfeffer, 1, "stueck"),
    ]);
    expect(rows).toEqual([
      { name: "Salz", amount: 0, unit: "prise", category: "Gewürze & Kräuter" },
      { name: "Pfeffer", amount: 0, unit: "prise", category: null },
    ]);
  });

  it("ohne Zuordnung bleibt der Rohname stehen", () => {
    expect(aggregateMapped([item(identityMapping("Hokkaido"), 1, "stueck")])).toEqual([
      { name: "Hokkaido", amount: 1, unit: "stueck", category: null },
    ]);
  });
});

describe("spoon-units", () => {
  it("rechnet 1 EL = 15 ml und 1 TL = 5 ml", () => {
    expect(convertSpoon(1, "el", "ml")).toBe(15);
    expect(convertSpoon(1, "tl", "ml")).toBe(5);
    expect(convertSpoon(1, "el", "tl")).toBe(3);
    expect(convertSpoon(30, "ml", "el")).toBe(2);
  });

  it("ml gewinnt, sonst TL", () => {
    expect(combinedSpoonUnit("el", "ml")).toBe("ml");
    expect(combinedSpoonUnit("tl", "ml")).toBe("ml");
    expect(combinedSpoonUnit("el", "tl")).toBe("tl");
    expect(combinedSpoonUnit("el", "el")).toBe("el");
  });

  it("nur EL, TL und ml gehören zusammen", () => {
    expect(sameUnitClass("el", "ml")).toBe(true);
    expect(sameUnitClass("l", "ml")).toBe(false);
    expect(sameUnitClass("g", "g")).toBe(true);
    expect(sameUnitClass("stueck", "g")).toBe(false);
  });
});

describe("applyMapping (Handeinträge, #370)", () => {
  const apply = (mapping: Mapping, amount: number, unit: string) => applyMapping(mapping, { amount, unit });

  it("noAmount: Menge 0 in prise, egal in welcher Einheit", () => {
    expect(apply(m("Salz", { handling: "noAmount" }), 2, "stueck")).toMatchObject({ name: "Salz", amount: 0, unit: "prise" });
  });

  it("zehe und ganz runden auf, nur bei stueck", () => {
    expect(apply(m("Knolle", { part: "zehe" }), 3, "stueck").amount).toBe(1);
    expect(apply(m("Knolle", { part: "zehe" }), 10, "stueck").amount).toBe(1);
    expect(apply(m("Knolle", { part: "ganz" }), 1.2, "stueck").amount).toBe(2);
    expect(apply(m("Knolle", { part: "ganz" }), 1.2, "g").amount).toBe(1.2);
  });

  it("skip lässt Menge und Einheit stehen", () => {
    expect(apply(m("Wasser", { handling: "skip" }), 1, "l")).toMatchObject({ name: "Wasser", amount: 1, unit: "l" });
  });
});
