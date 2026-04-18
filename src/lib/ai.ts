import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();

export type GeneratedRecipe = {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  instructions: string[];
  ingredients: {
    name: string;
    amount: number;
    unit: string;
    category: string;
  }[];
  tags: string[];
};

// Validate that the parsed response matches the expected shape
function validateGeneratedRecipe(data: unknown): GeneratedRecipe {
  if (!data || typeof data !== "object") throw new Error("Invalid response: not an object");
  const d = data as Record<string, unknown>;
  if (typeof d.title !== "string") throw new Error("Invalid response: missing title");
  if (!Array.isArray(d.instructions)) throw new Error("Invalid response: missing instructions");
  if (!Array.isArray(d.ingredients)) throw new Error("Invalid response: missing ingredients");
  return d as unknown as GeneratedRecipe;
}

export async function generateRecipe(params: {
  cuisine?: string;
  preferences?: string;
  pantryIngredients?: string[];
  language: string;
}): Promise<GeneratedRecipe> {
  const pantryContext = params.pantryIngredients?.length
    ? `Available ingredients in pantry: ${params.pantryIngredients.join(", ")}.`
    : "";

  const response = await client.messages.create({
    model: "claude-sonnet-4-6-20250514",
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: `Generate a recipe in ${params.language === "de" ? "German" : "English"}.
${params.cuisine ? `Cuisine: ${params.cuisine}` : ""}
${params.preferences ? `Preferences: ${params.preferences}` : ""}
${pantryContext}

Respond ONLY with a JSON object matching this exact schema (no markdown, no explanation):
{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (minutes),
  "cookTime": number (minutes),
  "instructions": ["step 1", "step 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "string"}],
  "tags": ["tag1", "tag2"]
}`,
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  // Strip potential markdown code blocks from response
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const parsed = JSON.parse(cleaned);
  return validateGeneratedRecipe(parsed);
}

export async function scanRecipeFromImage(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png" | "image/webp",
  language: string
): Promise<GeneratedRecipe> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6-20250514",
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: mediaType, data: imageBase64 },
          },
          {
            type: "text",
            text: `Extract the recipe from this image. Translate to ${language === "de" ? "German" : "English"} if needed.

Respond ONLY with a JSON object matching this exact schema (no markdown, no explanation):
{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (minutes, estimate if not shown),
  "cookTime": number (minutes, estimate if not shown),
  "instructions": ["step 1", "step 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "string"}],
  "tags": ["tag1", "tag2"]
}`,
          },
        ],
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const parsed = JSON.parse(cleaned);
  return validateGeneratedRecipe(parsed);
}
