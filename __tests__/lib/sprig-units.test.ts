// Sprigs and stems as units (#425).
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import { toUnit, UNITS_PIPE } from "@/lib/units";
import { parseIngredient } from "@/lib/recipe-scraper";
import { unitLabel, type UnitTranslator } from "@/lib/unit-label";
import { connectorUnit } from "@/lib/mcp/unit-text";
import { zutatKurz } from "@/lib/kd-timer";

describe("spellings", () => {
  it.each(["Zweig", "Zweige", "Zweigen", "Zweiglein", "sprig", "sprigs"])("%s is zweig", (word) => {
    expect(toUnit(word)).toBe("zweig");
  });

  it.each(["Stiel", "Stiele", "Stielen", "Stängel", "Stängeln", "Stengel", "stem", "stems"])("%s is stiel", (word) => {
    expect(toUnit(word)).toBe("stiel");
  });

  it.each(["stalk", "stalks", "Stange", "Stangen"])("%s is no unit", (word) => {
    expect(toUnit(word)).toBeUndefined();
  });

  it("reaches the AI prompts", () => {
    expect(UNITS_PIPE).toContain("|zweig|stiel");
  });

  it("puts the herb rule into all four prompts that extract or write ingredients", () => {
    const source = readFileSync("src/lib/ai.ts", "utf8");
    expect(source.match(/\$\{SPRIG_RULE\}/g)).toHaveLength(4);
  });
});

describe("link import", () => {
  it.each([
    ["4 Zweige Thymian", 4, "zweig", "Thymian"],
    ["3 Stiele glatte Petersilie", 3, "stiel", "glatte Petersilie"],
    ["8 Thymianzweige", 8, "zweig", "Thymian"],
    ["1 Thymianzweig", 1, "zweig", "Thymian"],
    ["4 Petersilienstiele", 4, "stiel", "Petersilie"],
    ["4 Petersilienstiele glatt", 4, "stiel", "Petersilie glatt"],
    ["3 Minzestängel", 3, "stiel", "Minze"],
    ["2 Minzzweige", 2, "zweig", "Minze"],
    ["2 Rosmarinzweige, gehackt", 2, "zweig", "Rosmarin, gehackt"],
    ["2 Rosmarin (Zweige)", 2, "zweig", "Rosmarin"],
  ])("%s", (text, amount, unit, name) => {
    expect(parseIngredient(text)).toEqual({ amount, unit, name });
  });

  it.each([
    ["2 Selleriestiele", "Selleriestiele"],
    ["2 Zimtstangen", "Zimtstangen"],
    ["2 stalks celery", "stalks celery"],
    ["2 Thymian- oder Rosmarinzweige", "Thymian- oder Rosmarinzweige"],
    ["2 Rosmarinzweige und Thymian", "Rosmarinzweige und Thymian"],
    ["2 Rhabarberstiele", "Rhabarberstiele"],
    ["1 Thymianzweigöl", "Thymianzweigöl"],
  ])("leaves %s as it is", (text, name) => {
    expect(parseIngredient(text)).toMatchObject({ name, unit: undefined });
  });

  it.each(["1 stem ginger", "stem ginger"])("keeps the product in %s", (text) => {
    const parsed = parseIngredient(text);
    expect(parsed.name).toBe("stem ginger");
    expect(parsed.unit).toBeUndefined();
  });

  it("still reads other stems", () => {
    expect(parseIngredient("2 stems parsley")).toEqual({ amount: 2, unit: "stiel", name: "parsley" });
    expect(parseIngredient("1 stem thyme")).toEqual({ amount: 1, unit: "stiel", name: "thyme" });
  });

  it.each(["Rosmarinzweige, Thymian", "Rosmarinzweige, Thymianzweige", "Rosmarin (Zweige), Petersilie"])(
    "does not split %s, a second herb follows",
    (name) => {
      expect(parseIngredient(`2 ${name}`)).toEqual({ amount: 2, unit: undefined, name });
    }
  );

  it("keeps a unit that is already there", () => {
    expect(parseIngredient("1 Bund Thymianzweige")).toEqual({ amount: 1, unit: "bund", name: "Thymianzweige" });
  });

  it("still asks about an amount that is a guess", () => {
    expect(parseIngredient("ca. 4 Zweige Thymian")).toEqual({ amount: "ca. 4", unit: "zweig", name: "Thymian" });
    expect(parseIngredient("ca. 4 Thymianzweige")).toEqual({ amount: "ca. 4", unit: "zweig", name: "Thymian" });
  });
});

function translator(labels: Record<string, string>): UnitTranslator {
  return Object.assign((key: string) => labels[key], { has: (key: string) => key in labels });
}

describe("labels", () => {
  const german = (unit: string, amount: number | string | null) =>
    unitLabel(unit, amount, translator(de.units), translator(de.unitsPlural));
  const english = (unit: string, amount: number) =>
    unitLabel(unit, amount, translator(en.units), translator(en.unitsPlural));

  it("uses singular for one and plural otherwise", () => {
    expect([german("zweig", 1), german("zweig", 4), german("stiel", 1), german("stiel", 4)]).toEqual([
      "Zweig", "Zweige", "Stiel", "Stiele",
    ]);
    expect([english("zweig", 1), english("zweig", 4), english("stiel", 1), english("stiel", 4)]).toEqual([
      "sprig", "sprigs", "stem", "stems",
    ]);
    expect([german("zweig", 0.5), german("zweig", 1.001)]).toEqual(["Zweige", "Zweig"]);
  });

  it("reads formatted and unclear amounts", () => {
    expect([german("zweig", "1"), german("zweig", "1,5"), german("zweig", "ca. 1"), german("zweig", "2-3")]).toEqual([
      "Zweig", "Zweige", "Zweig", "Zweige",
    ]);
    expect(german("zweig", null)).toBe("Zweig");
  });

  it("leaves other units as they are", () => {
    expect([german("dose", 4), german("stueck", 4), german("Glas", 4), german("", 4)]).toEqual([
      "Dose", "Stück", "Glas", "",
    ]);
  });

  it("writes the connector text in German and keeps other keys", () => {
    expect([connectorUnit("zweig", 1), connectorUnit("zweig", 4), connectorUnit("stiel", 0)]).toEqual([
      "Zweig", "Zweige", "Stiel",
    ]);
    expect(connectorUnit("handvoll", 4)).toBe("handvoll");
  });

  it("is cut off a short timer name like other amounts", () => {
    expect(zutatKurz("4 Zweige Thymian")).toBe("Thymian");
    expect(zutatKurz("2 sprigs thyme")).toBe("thyme");
  });
});
