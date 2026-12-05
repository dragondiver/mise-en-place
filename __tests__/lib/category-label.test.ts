import { describe, it, expect } from "vitest";
import { INGREDIENT_CATEGORIES } from "@/lib/categories";
import { categoryLabel, type CategoryTranslator } from "@/lib/category-label";
import de from "../../messages/de.json";
import en from "../../messages/en.json";

function translator(messages: Record<string, string>): CategoryTranslator {
  const t = ((key: string) => messages[key]) as CategoryTranslator;
  t.has = (key: string) => key in messages;
  return t;
}

describe("categoryLabel", () => {
  it("jede Kategorie hat in de und en einen nicht leeren Eintrag", () => {
    for (const cat of INGREDIENT_CATEGORIES) {
      expect(de.categories[cat as keyof typeof de.categories], `de: ${cat}`).toBeTruthy();
      expect(en.categories[cat as keyof typeof en.categories], `en: ${cat}`).toBeTruthy();
    }
  });

  it("de und en enthalten keine Einträge außerhalb der Kategorieliste", () => {
    const keys = [...INGREDIENT_CATEGORIES].sort();
    expect(Object.keys(de.categories).sort()).toEqual(keys);
    expect(Object.keys(en.categories).sort()).toEqual(keys);
  });

  it("übersetzt bekannte Schlüssel in beide Sprachen", () => {
    expect(categoryLabel("Obst & Gemüse", translator(en.categories))).toBe("Fruit & Vegetables");
    expect(categoryLabel("Obst & Gemüse", translator(de.categories))).toBe("Obst & Gemüse");
  });

  it("zeigt unbekannte Werte unverändert", () => {
    expect(categoryLabel("Haustier", translator(en.categories))).toBe("Haustier");
    expect(categoryLabel("", translator(en.categories))).toBe("");
  });

  it("fängt einen werfenden Übersetzer ab", () => {
    const t = (() => {
      throw new Error("boom");
    }) as unknown as CategoryTranslator;
    t.has = () => true;
    expect(categoryLabel("Getränke", t)).toBe("Getränke");
  });
});
