import { describe, it, expect, vi } from "vitest";
import { UNITS, toUnit, toUnitOrFallback } from "@/lib/units";
import { createRecipeSchema } from "@/lib/validators";
import fs from "node:fs";
import path from "node:path";

describe("units (#160)", () => {
  it("maps spellings to a unit, unknown words to undefined", () => {
    expect(toUnit("Handvoll")).toBe("handvoll");
    expect(toUnit("handful")).toBe("handvoll");
    expect(toUnit("EL.")).toBe("el");
    expect(toUnit("Glas")).toBeUndefined();
  });

  it("matches the Prisma enum and both translations", () => {
    const schema = fs.readFileSync(path.join(__dirname, "../../prisma/schema.prisma"), "utf8");
    const enumBody = schema.match(/enum Unit \{([^}]*)\}/)![1];
    expect(enumBody.trim().split(/\s+/)).toEqual([...UNITS]);

    for (const lang of ["de", "en"]) {
      const messages = JSON.parse(fs.readFileSync(path.join(__dirname, `../../messages/${lang}.json`), "utf8"));
      expect(Object.keys(messages.units).sort()).toEqual([...UNITS].sort());
    }
  });

  it("accepts Handvoll in a recipe", () => {
    const parsed = createRecipeSchema.parse({
      title: "Melanzane",
      instructions: ["Schichten"],
      ingredients: [{ name: "Parmesan", amount: 4, unit: "Handvoll" }],
    });
    expect(parsed.ingredients[0].unit).toBe("handvoll");
  });
});

describe("toUnitOrFallback (#177)", () => {
  it("recognises an alias without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(toUnitOrFallback("Tbsp.", "test")).toBe("el");
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("falls back to stueck with a warning for unknown or non-text units", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(toUnitOrFallback("Glas", "test")).toBe("stueck");
    expect(toUnitOrFallback(undefined, "test")).toBe("stueck");
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
