import { describe, it, expect } from "vitest";
import { loginSchema, registerSchema, createRecipeSchema, updateRecipeSchema, webUpdateRecipeSchema } from "@/lib/validators";

describe("loginSchema", () => {
  it("rejects passwords shorter than 12 characters", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "short",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid credentials", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid email", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "securepassword123",
    });
    expect(result.success).toBe(false);
  });
});

describe("registerSchema", () => {
  it("requires name and familyName", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid registration data", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
      name: "Max",
      familyName: "Mustermann Familie",
    });
    expect(result.success).toBe(true);
  });
});

describe("createRecipeSchema", () => {
  it("requires at least one ingredient", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [],
    });
    expect(result.success).toBe(false);
  });

  it("accepts a valid recipe", () => {
    const result = createRecipeSchema.safeParse({
      title: "Pasta Carbonara",
      servings: 2,
      instructions: ["Nudeln kochen", "Sauce machen"],
      ingredients: [
        { name: "Spaghetti", amount: 200, unit: "g" },
        { name: "Speck", amount: 100, unit: "g" },
      ],
    });
    expect(result.success).toBe(true);
  });

  // AI-generated recipe edge cases
  it("accepts amount = 0 (Prise Salz)", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Salz", amount: 0, unit: "prise" }],
    });
    expect(result.success).toBe(true);
  });

  it("rounds float servings to int", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Mehl", amount: 200, unit: "g" }],
      servings: 3.7,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.servings).toBe(4);
    }
  });

  it("rounds float prepTime/cookTime to int", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Mehl", amount: 200, unit: "g" }],
      prepTime: 1.5,
      cookTime: 30.7,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.prepTime).toBe(2);
      expect(result.data.cookTime).toBe(31);
    }
  });

  it("normalizes unit aliases (stück → stueck)", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Ei", amount: 2, unit: "stück" }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.ingredients[0].unit).toBe("stueck");
    }
  });

  it("normalizes unit aliases (tbsp → el)", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Öl", amount: 2, unit: "tbsp" }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.ingredients[0].unit).toBe("el");
    }
  });

  it("normalizes unit aliases (tsp → tl)", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Salz", amount: 1, unit: "tsp" }],
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown units", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [{ name: "Wasser", amount: 1, unit: "gallon" }],
    });
    expect(result.success).toBe(false);
  });

  it("accepts a full AI-generated recipe payload", () => {
    const result = createRecipeSchema.safeParse({
      title: "Spaghetti Bolognese",
      description: "Ein klassisches Pastagericht",
      servings: 4,
      prepTime: 15.0,
      cookTime: 45.5,
      source: "ai_generated",
      instructions: ["Zwiebeln anbraten", "Hack hinzufügen", "Sauce köcheln lassen"],
      tags: ["Pasta", "Klassiker"],
      ingredients: [
        { name: "Spaghetti", amount: 400, unit: "g", category: "Nudeln" },
        { name: "Hackfleisch", amount: 500, unit: "g", category: "Fleisch" },
        { name: "Salz", amount: 0, unit: "prise", category: "Gewürze" },
        { name: "Olivenöl", amount: 2, unit: "el", category: "Öl" },
      ],
    });
    expect(result.success).toBe(true);
  });
});

describe("webUpdateRecipeSchema (Küche von Hand, #157)", () => {
  it("nimmt eine Küche der Liste und null für keine", () => {
    expect(webUpdateRecipeSchema.safeParse({ cuisine: "indisch" }).data?.cuisine).toBe("indisch");
    expect(webUpdateRecipeSchema.safeParse({ cuisine: null }).data?.cuisine).toBeNull();
    expect(webUpdateRecipeSchema.safeParse({}).data).not.toHaveProperty("cuisine");
  });
  it("lehnt eine Küche außerhalb der Liste ab", () => {
    expect(webUpdateRecipeSchema.safeParse({ cuisine: "thailändisch" }).success).toBe(false);
  });
  it("der gemeinsame updateRecipeSchema (Agent, MCP) kennt die Küche nicht und verwirft sie", () => {
    const parsed = updateRecipeSchema.safeParse({ title: "X", cuisine: "indisch" });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty("cuisine");
    expect(createRecipeSchema.shape).not.toHaveProperty("cuisine");
  });
});

describe("Rezept-Schema: Warengruppe (#406) und Leeren mit null (#403)", () => {
  const rezept = {
    title: "X",
    instructions: ["a"],
    ingredients: [{ name: "Mehl", category: "Quatsch", amount: 1, unit: "g" }],
  };

  it("macht aus einer unbekannten Warengruppe Sonstiges, eine bekannte bleibt", () => {
    expect(createRecipeSchema.parse(rezept).ingredients[0].category).toBe("Sonstiges");
    const bekannt = { ...rezept.ingredients[0], category: "Tiefkühl" };
    expect(updateRecipeSchema.parse({ ingredients: [bekannt] }).ingredients?.[0].category).toBe("Tiefkühl");
  });

  it("lässt beim Ändern null stehen, statt 0 daraus zu runden", () => {
    const leer = { description: null, prepTime: null, cookTime: null };
    expect(updateRecipeSchema.parse(leer)).toMatchObject(leer);
    expect(webUpdateRecipeSchema.parse(leer)).toMatchObject(leer);
  });

  it("nimmt null beim Anlegen weiterhin nicht an", () => {
    for (const feld of ["description", "prepTime", "cookTime"]) {
      expect(createRecipeSchema.safeParse({ ...rezept, [feld]: null }).success).toBe(false);
    }
  });
});
