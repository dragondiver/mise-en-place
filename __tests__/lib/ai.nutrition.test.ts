import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => {
  function Anthropic() {
    return { messages: { create: mockCreate }, beta: { messages: { create: mockCreate } } };
  }
  return { default: Anthropic };
});

import { estimateNutrition } from "@/lib/ai";

describe("estimateNutrition", () => {
  beforeEach(() => vi.clearAllMocks());

  const ingredients = [
    { name: "Hähnchenbrust", amount: 200, unit: "g" },
    { name: "Reis", amount: 100, unit: "g" },
  ];

  it("returns parsed nutrition values from AI response", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            caloriesPerServing: 432.0,
            proteinPerServing: 31.5,
            fatPerServing: 8.2,
            saturatedFatPerServing: 2.1,
            carbsPerServing: 55.0,
            sugarPerServing: 1.0,
            fiberPerServing: 1.5,
          }),
        },
      ],
    });

    const result = await estimateNutrition(ingredients, 2);

    expect(result).not.toBeNull();
    expect(result!.caloriesPerServing).toBe(432);
    expect(result!.proteinPerServing).toBe(31.5);
    expect(result!.fatPerServing).toBe(8.2);
    expect(result!.saturatedFatPerServing).toBe(2.1);
    expect(result!.carbsPerServing).toBe(55);
    expect(result!.sugarPerServing).toBe(1);
    expect(result!.fiberPerServing).toBe(1.5);
  });

  it("strips markdown code block from AI response", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: "```json\n" + JSON.stringify({
            caloriesPerServing: 300,
            proteinPerServing: 20,
            fatPerServing: 10,
            saturatedFatPerServing: 3,
            carbsPerServing: 30,
            sugarPerServing: 5,
            fiberPerServing: 2,
          }) + "\n```",
        },
      ],
    });

    const result = await estimateNutrition(ingredients, 4);
    expect(result).not.toBeNull();
    expect(result!.caloriesPerServing).toBe(300);
  });

  it("returns null when AI response is not valid JSON", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "Entschuldigung, ich kann das nicht schätzen." }],
    });

    const result = await estimateNutrition(ingredients, 4);
    expect(result).toBeNull();
  });

  it("returns null when AI call throws", async () => {
    mockCreate.mockRejectedValueOnce(new Error("API error"));

    const result = await estimateNutrition(ingredients, 4);
    expect(result).toBeNull();
  });

  it("rounds values to one decimal place", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            caloriesPerServing: 432.456,
            proteinPerServing: 31.555,
            fatPerServing: 8.234,
            saturatedFatPerServing: 2.111,
            carbsPerServing: 55.009,
            sugarPerServing: 1.049,
            fiberPerServing: 1.550,
          }),
        },
      ],
    });

    const result = await estimateNutrition(ingredients, 2);
    expect(result!.caloriesPerServing).toBe(432.5);
    expect(result!.proteinPerServing).toBe(31.6);
  });
});
