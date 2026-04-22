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

// Strip markdown code block wrappers from AI responses
export function stripMarkdownCodeBlock(text: string): string {
  return text.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
}

// Validate that the parsed response matches the expected shape.
// Required fields (title, instructions, ingredients) throw on failure.
// Optional fields fall back to safe defaults.
export function validateGeneratedRecipe(data: unknown): GeneratedRecipe {
  if (!data || typeof data !== "object") throw new Error("Invalid response: not an object");
  const d = data as Record<string, unknown>;

  if (typeof d.title !== "string") throw new Error("Invalid response: missing title");
  if (!Array.isArray(d.instructions)) throw new Error("Invalid response: missing instructions");
  if (!Array.isArray(d.ingredients)) throw new Error("Invalid response: missing ingredients");

  const servings =
    typeof d.servings === "number" && d.servings > 0 ? d.servings : 4;
  const prepTime =
    typeof d.prepTime === "number" && d.prepTime >= 0 ? d.prepTime : 0;
  const cookTime =
    typeof d.cookTime === "number" && d.cookTime >= 0 ? d.cookTime : 0;
  const description = typeof d.description === "string" ? d.description : "";
  const tags = Array.isArray(d.tags) ? (d.tags as string[]) : [];

  return {
    title: d.title,
    description,
    servings,
    prepTime,
    cookTime,
    instructions: d.instructions as string[],
    ingredients: d.ingredients as GeneratedRecipe["ingredients"],
    tags,
  };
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
    model: "claude-sonnet-4-5",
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
  const cleaned = stripMarkdownCodeBlock(text);
  const parsed = JSON.parse(cleaned);
  return validateGeneratedRecipe(parsed);
}

export async function scanRecipeFromImage(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png" | "image/webp",
  language: string
): Promise<GeneratedRecipe> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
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
  const cleaned = stripMarkdownCodeBlock(text);
  const parsed = JSON.parse(cleaned);
  return validateGeneratedRecipe(parsed);
}

export type AggregatedIngredient = {
  name: string;
  amount: number;
  unit: string;
  category: string;
};

export async function aggregateShoppingIngredients(
  ingredients: { name: string; amount: number; unit: string; recipeName: string }[],
  language: string
): Promise<AggregatedIngredient[]> {
  const ingredientLines = ingredients
    .map((i) => `- ${i.amount} ${i.unit} ${i.name} (${i.recipeName})`)
    .join("\n");

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: `Du bist ein Einkaufslisten-Assistent. Fasse diese Zutaten aus verschiedenen Rezepten zu einer optimierten Einkaufsliste zusammen.

Regeln:
- Gleiche Zutaten zusammenfassen und Mengen addieren (z.B. "Zwiebel" + "Zwiebeln" = eine Position)
- Einheiten wo sinnvoll konvertieren (z.B. 500g + 500g = 1kg)
- Erlaubte Einheiten: g, kg, ml, l, stueck, el, tl, prise, bund, dose, packung
- Kategorien zuweisen: Gemüse, Obst, Fleisch, Fisch, Milchprodukte, Getreide, Gewürze, Öl & Essig, Konserven, Tiefkühl, Getränke, Sonstiges
- ${language === "de" ? "Deutsche" : "English"} Bezeichnungen verwenden
- Sei pragmatisch: "Knoblauchzehe" und "Knoblauch" sind dasselbe

Zutaten:
${ingredientLines}

Antworte NUR mit einem JSON-Array (kein Markdown, keine Erklärung):
[{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "string"}]`,
      },
    ],
  });

  const aiText = response.content[0].type === "text" ? response.content[0].text : "";
  const aiCleaned = stripMarkdownCodeBlock(aiText);
  const aiParsed = JSON.parse(aiCleaned);

  if (!Array.isArray(aiParsed)) throw new Error("Invalid response: not an array");

  return aiParsed.map((item: Record<string, unknown>) => ({
    name: typeof item.name === "string" ? item.name : "Unbekannt",
    amount: typeof item.amount === "number" ? item.amount : 1,
    unit: typeof item.unit === "string" ? item.unit : "stueck",
    category: typeof item.category === "string" ? item.category : "Sonstiges",
  }));
}
