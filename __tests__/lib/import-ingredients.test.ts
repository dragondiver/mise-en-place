import { describe, it, expect, vi, afterEach } from "vitest";
import { importUnit, mergeImportIngredients } from "@/lib/import-ingredients";

afterEach(() => vi.restoreAllMocks());

describe("importUnit", () => {
  it("kennt Aliase", () => {
    expect(importUnit("Tbsp")).toBe("el");
  });
  it("ohne Einheit: stueck, ohne Warnung", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(importUnit(undefined)).toBe("stueck");
    expect(importUnit("")).toBe("stueck");
    expect(warn).not.toHaveBeenCalled();
  });
  it("unbekannte Einheit: stueck mit Warnung", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(importUnit("cup")).toBe("stueck");
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("mergeImportIngredients", () => {
  it("addiert gleiche Zutat in gleicher Einheit statt eine Menge zu verwerfen", () => {
    const r = mergeImportIngredients([
      [{ name: "Mehl", amount: 200, unit: "g" }],
      [{ name: "mehl", amount: 100, unit: "g" }],
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: "Mehl", amount: 300, unit: "g" });
  });
  it("rechnet g und kg zusammen", () => {
    const r = mergeImportIngredients([
      [{ name: "Zucker", amount: 800, unit: "g" }],
      [{ name: "Zucker", amount: 0.5, unit: "kg" }],
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ amount: 1.3, unit: "kg" });
  });
  it("gleiche Zutat mit unvereinbarer Einheit bleibt getrennt", () => {
    const r = mergeImportIngredients([
      [{ name: "Butter", amount: 100, unit: "g" }],
      [{ name: "Butter", amount: 2, unit: "el" }],
    ]);
    expect(r).toHaveLength(2);
  });
  it("leere Eingabe gibt leere Liste", () => {
    expect(mergeImportIngredients([[], []])).toEqual([]);
  });
});
