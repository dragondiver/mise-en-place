import { describe, it, expect, vi } from "vitest";

// Mock the Anthropic SDK to prevent browser-environment error at module load time
vi.mock("@anthropic-ai/sdk", () => {
  class Anthropic {}
  return { default: Anthropic };
});

import { validateGeneratedRecipe, stripMarkdownCodeBlock } from "@/lib/ai";

const validRecipe = {
  title: "Pasta Carbonara",
  description: "A classic Italian dish",
  servings: 4,
  prepTime: 10,
  cookTime: 20,
  instructions: ["Boil water", "Cook pasta", "Mix with sauce"],
  ingredients: [
    { name: "Spaghetti", amount: 200, unit: "g", category: "pasta" },
  ],
  tags: ["italian", "pasta"],
};

describe("validateGeneratedRecipe", () => {
  it("returns the recipe when valid", () => {
    const result = validateGeneratedRecipe(validRecipe);
    expect(result.title).toBe("Pasta Carbonara");
    expect(result.instructions).toHaveLength(3);
    expect(result.ingredients).toHaveLength(1);
  });

  it("throws when title is missing", () => {
    const data = { ...validRecipe, title: undefined };
    expect(() => validateGeneratedRecipe(data)).toThrow("missing title");
  });

  it("throws when instructions is not an array", () => {
    const data = { ...validRecipe, instructions: "Step 1. Step 2." };
    expect(() => validateGeneratedRecipe(data)).toThrow("missing instructions");
  });

  it("throws when instructions is missing", () => {
    const { instructions: _instructions, ...data } = validRecipe;
    expect(() => validateGeneratedRecipe(data)).toThrow("missing instructions");
  });

  it("throws when ingredients is not an array", () => {
    const data = { ...validRecipe, ingredients: "flour, eggs" };
    expect(() => validateGeneratedRecipe(data)).toThrow("missing ingredients");
  });

  it("throws when ingredients is missing", () => {
    const { ingredients: _ingredients, ...data } = validRecipe;
    expect(() => validateGeneratedRecipe(data)).toThrow("missing ingredients");
  });

  it("defaults servings to 4 when missing", () => {
    const { servings: _servings, ...data } = validRecipe;
    const result = validateGeneratedRecipe(data);
    expect(result.servings).toBe(4);
  });

  it("defaults servings to 4 when invalid (zero)", () => {
    const result = validateGeneratedRecipe({ ...validRecipe, servings: 0 });
    expect(result.servings).toBe(4);
  });

  it("defaults tags to [] when missing", () => {
    const { tags: _tags, ...data } = validRecipe;
    const result = validateGeneratedRecipe(data);
    expect(result.tags).toEqual([]);
  });

  it("defaults description to '' when missing", () => {
    const { description: _description, ...data } = validRecipe;
    const result = validateGeneratedRecipe(data);
    expect(result.description).toBe("");
  });

  it("defaults prepTime to 0 when missing", () => {
    const { prepTime: _prepTime, ...data } = validRecipe;
    const result = validateGeneratedRecipe(data);
    expect(result.prepTime).toBe(0);
  });

  it("defaults cookTime to 0 when missing", () => {
    const { cookTime: _cookTime, ...data } = validRecipe;
    const result = validateGeneratedRecipe(data);
    expect(result.cookTime).toBe(0);
  });

  it("defaults prepTime to 0 when negative", () => {
    const result = validateGeneratedRecipe({ ...validRecipe, prepTime: -5 });
    expect(result.prepTime).toBe(0);
  });

  it("throws when data is not an object", () => {
    expect(() => validateGeneratedRecipe(null)).toThrow("not an object");
    expect(() => validateGeneratedRecipe("string")).toThrow("not an object");
  });
});

describe("stripMarkdownCodeBlock", () => {
  it("returns clean JSON unchanged (after trim)", () => {
    const json = '{"title":"Test"}';
    expect(stripMarkdownCodeBlock(json)).toBe(json);
  });

  it("strips ```json...``` wrapper", () => {
    const input = '```json\n{"title":"Test"}\n```';
    expect(stripMarkdownCodeBlock(input)).toBe('{"title":"Test"}');
  });

  it("strips ``` (no language tag) wrapper", () => {
    const input = '```\n{"title":"Test"}\n```';
    expect(stripMarkdownCodeBlock(input)).toBe('{"title":"Test"}');
  });

  it("strips language tags beyond json (e.g. ```javascript)", () => {
    const input = "```javascript\nconsole.log('hi')\n```";
    expect(stripMarkdownCodeBlock(input)).toBe("console.log('hi')");
  });

  it("trims surrounding whitespace", () => {
    const input = "  \n  {\"title\":\"Test\"}  \n  ";
    expect(stripMarkdownCodeBlock(input)).toBe('{"title":"Test"}');
  });
});
