import { describe, it, expect } from "vitest";
import { loginSchema, registerSchema, createRecipeSchema } from "@/lib/validators";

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
});
