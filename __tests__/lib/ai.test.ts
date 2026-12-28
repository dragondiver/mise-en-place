import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted runs before vi.mock, so mockCreate is available inside the factory
const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }));

// Mock the Anthropic SDK to prevent browser-environment error at module load time
vi.mock("@anthropic-ai/sdk", () => {
  function Anthropic() {
    return { messages: { create: mockCreate }, beta: { messages: { create: mockCreate } } };
  }
  return { default: Anthropic };
});

import { validateGeneratedRecipe, stripMarkdownCodeBlock, extractShoppingItemsWithAI, scanRecipeFromImage, extractRecipesWithAI, EXTRACT_MAX_PAGE_CHARS, translateRecipe, TranslationFailedError, categorizeIngredients, assignShoppingNames, estimateNutrition, assignStepIngredients, profileRecipe } from "@/lib/ai";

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

describe("extractShoppingItemsWithAI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parses valid items from AI response", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify([
            { name: "Milch", amount: 2, unit: "l" },
            { name: "Eier", amount: 6, unit: "stueck" },
          ]),
        },
      ],
    });

    const result = await extractShoppingItemsWithAI("base64data", "image/jpeg", "de");

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ name: "Milch", amount: 2, unit: "l" });
    expect(result[1]).toMatchObject({ name: "Eier", amount: 6, unit: "stueck" });
  });

  it("returns empty array when AI returns empty list", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "[]" }],
    });

    const result = await extractShoppingItemsWithAI("base64data", "image/png", "de");

    expect(result).toEqual([]);
  });

  it("defaults amount to 1 and unit to stueck for items with missing values", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify([
            { name: "Brot" },
            { name: "Butter", amount: null, unit: "invalid_unit" },
          ]),
        },
      ],
    });

    const result = await extractShoppingItemsWithAI("base64data", "image/webp", "en");

    expect(result[0]).toMatchObject({ name: "Brot", amount: 1, unit: "stueck" });
    expect(result[1]).toMatchObject({ name: "Butter", amount: 1, unit: "stueck" });
  });

  it("returns empty array when AI response is not valid JSON", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "Sorry, I cannot process that image." }],
    });

    const result = await extractShoppingItemsWithAI("base64data", "image/jpeg", "de");
    expect(result).toEqual([]);
  });

  it("returns empty array when AI response is a non-array JSON value", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: '{"error": "no items"}' }],
    });

    const result = await extractShoppingItemsWithAI("base64data", "image/jpeg", "de");
    expect(result).toEqual([]);
  });
});

describe("validateGeneratedRecipe — photoRegion", () => {
  const base = {
    title: "Test",
    description: "Beschreibung",
    servings: 2,
    prepTime: 10,
    cookTime: 20,
    instructions: ["Kochen."],
    ingredients: [{ name: "Ei", amount: 1, unit: "stueck", category: "Milchprodukte & Eier" }],
    tags: [],
  };

  it("gibt photoRegion durch wenn vorhanden und gültig", () => {
    const result = validateGeneratedRecipe({ ...base, photoRegion: { x: 10, y: 20, w: 50, h: 40 } });
    expect(result.photoRegion).toEqual({ x: 10, y: 20, w: 50, h: 40 });
  });

  it("gibt undefined zurück wenn photoRegion fehlt", () => {
    const result = validateGeneratedRecipe(base);
    expect(result.photoRegion).toBeUndefined();
  });

  it("gibt undefined zurück wenn photoRegion ungültig ist", () => {
    const result = validateGeneratedRecipe({ ...base, photoRegion: { x: "links", y: 0, w: 50, h: 40 } });
    expect(result.photoRegion).toBeUndefined();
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

describe("scanRecipeFromImage prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue({
      content: [{ type: "text", text: JSON.stringify({
        title: "Test",
        description: "",
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        instructions: ["Schritt 1"],
        ingredients: [{ name: "Salz", amount: 1, unit: "prise", category: "Sonstiges" }],
        tags: [],
        hasPhoto: false,
      })}],
    });
  });

  it("sends prompt that instructs nachkochbar step order", async () => {
    await scanRecipeFromImage("base64data", "image/jpeg", "de");
    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content[1].text as string;
    expect(promptText).toMatch(/nachkochen/i);
    expect(promptText).toMatch(/oben nach unten/i);
    expect(promptText).toMatch(/Lesefehler/i);
  });

  it("uses max_tokens of at least 3000", async () => {
    await scanRecipeFromImage("base64data", "image/jpeg", "de");
    const call = mockCreate.mock.calls[0][0];
    expect(call.max_tokens).toBeGreaterThanOrEqual(3000);
  });
});

describe("extractRecipesWithAI prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue({
      content: [{ type: "text", text: JSON.stringify([
        {
          title: "Testrezept",
          instructions: ["Schritt 1"],
          ingredients: [{ name: "Mehl", amount: 200, unit: "g" }],
        },
      ])}],
    });
  });

  it("sends prompt that instructs nachkochbar step order", async () => {
    await extractRecipesWithAI("some page text");
    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content as string;
    expect(promptText).toMatch(/nachkochen/i);
    expect(promptText).toMatch(/oben nach unten/i);
    expect(promptText).toMatch(/Lesefehler/i);
  });

  it("uses max_tokens of at least 3000", async () => {
    await extractRecipesWithAI("some page text");
    const call = mockCreate.mock.calls[0][0];
    expect(call.max_tokens).toBeGreaterThanOrEqual(3000);
  });

  it("includes unit enum in prompt", async () => {
    await extractRecipesWithAI("some page text");
    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content as string;
    expect(promptText).toMatch(/g\|kg\|ml/i);
  });
});

describe("extractRecipesWithAI Textgrenze (#382)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: "[]" }] });
  });
  const prompt = () => mockCreate.mock.calls[0][0].messages[0].content as string;

  it("reicht einen Text bis zur Grenze vollständig durch und warnt nicht", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await extractRecipesWithAI("a".repeat(EXTRACT_MAX_PAGE_CHARS - 4) + "ENDE");
    expect(prompt()).toContain("ENDE");
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("kürzt darüber und warnt mit beiden Längen, ohne Inhalt", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await extractRecipesWithAI("geheimerinhalt".repeat(5000)); // 70.000 Zeichen
    const geloggt = JSON.stringify(warn.mock.calls);
    expect(geloggt).toContain("70000");
    expect(geloggt).toContain(String(EXTRACT_MAX_PAGE_CHARS));
    expect(geloggt).not.toContain("geheimerinhalt");
    expect(prompt().split("geheimerinhalt").length - 1).toBeLessThan(5000);
    warn.mockRestore();
  });
});

describe("categorizeIngredients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function aiReturns(items: unknown) {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: JSON.stringify(items) }],
      stop_reason: "end_turn",
    });
  }

  it("returns a category per ingredient", async () => {
    aiReturns([
      { name: "Tomate", category: "Obst & Gemüse" },
      { name: "Hackfleisch", category: "Fleisch & Fisch" },
    ]);

    const result = await categorizeIngredients(["Tomate", "Hackfleisch"], "de");

    expect(result).toEqual([
      { name: "Tomate", category: "Obst & Gemüse" },
      { name: "Hackfleisch", category: "Fleisch & Fisch" },
    ]);
  });

  it("returns no result for an empty input without calling the AI", async () => {
    const result = await categorizeIngredients([], "de");
    expect(result).toEqual([]);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("skips categories that are not in the known list", async () => {
    aiReturns([
      { name: "Tomate", category: "Gemüseabteilung" },
      { name: "Milch", category: "Milchprodukte & Eier" },
    ]);

    const result = await categorizeIngredients(["Tomate", "Milch"], "de");

    expect(result).toEqual([{ name: "Milch", category: "Milchprodukte & Eier" }]);
  });

  it("skips names that were not part of the request", async () => {
    aiReturns([
      { name: "Tomate", category: "Obst & Gemüse" },
      { name: "Erfundene Zutat", category: "Obst & Gemüse" },
    ]);

    const result = await categorizeIngredients(["Tomate"], "de");

    expect(result).toEqual([{ name: "Tomate", category: "Obst & Gemüse" }]);
  });

  it("matches names back case- and whitespace-insensitively", async () => {
    aiReturns([{ name: "rote  ZWIEBEL", category: "Obst & Gemüse" }]);

    const result = await categorizeIngredients(["Rote Zwiebel"], "de");

    expect(result).toEqual([{ name: "Rote Zwiebel", category: "Obst & Gemüse" }]);
  });

  it("keeps only the first entry when the AI repeats a name", async () => {
    aiReturns([
      { name: "Tomate", category: "Obst & Gemüse" },
      { name: "Tomate", category: "Konserven & Fertigprodukte" },
    ]);

    const result = await categorizeIngredients(["Tomate"], "de");

    expect(result).toEqual([{ name: "Tomate", category: "Obst & Gemüse" }]);
  });

  it("returns nothing when the AI response is not valid JSON", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "Ich kann das nicht kategorisieren." }],
      stop_reason: "end_turn",
    });

    const result = await categorizeIngredients(["Tomate"], "de");
    expect(result).toEqual([]);
  });

  it("returns nothing when the AI response is not an array", async () => {
    aiReturns({ Tomate: "Obst & Gemüse" });

    const result = await categorizeIngredients(["Tomate"], "de");
    expect(result).toEqual([]);
  });

  it("splits requests larger than 40 names into chunks", async () => {
    const names = Array.from({ length: 45 }, (_, i) => `Zutat ${i + 1}`);
    mockCreate.mockImplementation(async ({ messages }: { messages: { content: string }[] }) => {
      const chunk = names.filter((n) =>
        new RegExp(`\\d+\\. ${n}$`, "m").test(messages[0].content)
      );
      return {
        content: [
          { type: "text", text: JSON.stringify(chunk.map((n) => ({ name: n, category: "Sonstiges" }))) },
        ],
        stop_reason: "end_turn",
      };
    });

    const result = await categorizeIngredients(names, "de");

    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(45);
  });

  it("does not ask the AI to rename ingredients", async () => {
    aiReturns([{ name: "Tomate", category: "Obst & Gemüse" }]);

    await categorizeIngredients(["Tomate"], "de");

    const promptText = mockCreate.mock.calls[0][0].messages[0].content as string;
    expect(promptText).toMatch(/nicht umbenennen/i);
    expect(promptText).toContain("Obst & Gemüse");
  });

  // #134: frische Kräuter zum Gemüse, getrocknete ins Gewürzregal
  it("sends the fresh-vs-dried herb rule", async () => {
    aiReturns([{ name: "Koriandergrün", category: "Obst & Gemüse" }]);

    await categorizeIngredients(["Koriandergrün"], "de");

    const promptText = mockCreate.mock.calls[0][0].messages[0].content as string;
    expect(promptText).toMatch(/Frische Kräuter gehören zu "Obst & Gemüse"/);
    expect(promptText).toMatch(/Getrocknete Kräuter und Gewürze gehören zu "Gewürze & Kräuter"/);
    expect(promptText).toContain("Koriandergrün");
    expect(promptText).toContain("Oregano, getrocknet");
  });
});

describe("assignShoppingNames prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "[]" }],
      stop_reason: "end_turn",
    });
  });

  const prompt = () => mockCreate.mock.calls[0][0].messages[0].content as string;

  // #134: dieselbe Regel, sonst überschreibt "Liste generieren" die Kategorie
  it("sends the fresh-vs-dried herb rule and keeps 'frisch' in the name", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await assignShoppingNames(["Basilikum, frisch"], [], "de");

    expect(prompt()).toMatch(/Frische Kräuter gehören zu "Obst & Gemüse"/);
    expect(prompt()).toMatch(/"frisch" bzw\. "getrocknet" bleibt im Namen/);
  });

  it("numbers the raw names and lists the existing shopping names (#370)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await assignShoppingNames(["Meersalz", "Kochend heißes Wasser"], ["Zwiebel, rot"], "de");

    expect(prompt()).toContain("1. Meersalz\n2. Kochend heißes Wasser");
    expect(prompt()).toContain("- Zwiebel, rot");
    expect(prompt()).toMatch(/Größe/);
    expect(prompt()).toMatch(/"skip"/);
    expect(prompt()).toMatch(/"noAmount"/);
    expect(prompt()).toMatch(/"zehe"/);
  });

  // Zu weit gefasste Regeln ("in jeder Form") hätten Kokoswasser und Cayennepfeffer weggeworfen.
  it("limits skip and noAmount to plain water, salt and pepper and names counter-examples as normal", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await assignShoppingNames(["Kokoswasser"], [], "de");

    const text = prompt();
    expect(text).not.toMatch(/in jeder Form/);
    expect(text).toMatch(/Salz oder Pfeffer als Würze, auch mit Zusatz wie "Meersalz", "schwarz", "aus der Mühle"/);
    for (const name of ["Cayennepfeffer", "Pfefferkörner, rosa", "Selleriesalz", "Kokoswasser", "Rosenwasser"]) {
      expect(text).toContain(`"${name}"`);
    }
    expect(text).toMatch(/Eigene Waren sind "normal"/);
    expect(text).toMatch(/Eigene Waren mit "Wasser" im Namen sind "normal"/);
  });

  // Das Modell las "Schnitt" als Fleischstück: Lammhachse wurde in allen 3 Läufen zu "Lamm".
  it("separates how something is cut from the cut of meat and takes the first of two alternatives", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await assignShoppingNames(["Lammhachsen (6 ganze) oder 1 Lammschulter"], [], "de");

    const text = prompt();
    expect(text).toMatch(/wie die Ware geschnitten oder zubereitet wird/);
    expect(text).toContain('"in Stücke gesägt"');
    expect(text).toMatch(/Fleisch- und Fischstücke wie Hachse, Schulter, Keule, Brust, Filet, Hüfte, Kotelett/);
    expect(text).toContain('"Lammhachsen, in Stücke gesägt" → "Lammhachse"');
    expect(text).toMatch(/Bei Alternativen \("A oder B"\) gilt die erste Ware/);
    expect(text).toContain('→ "Lammhachse"');
  });
});

// #370: Die Antwort kommt über die Nummer. Was nicht lesbar zugeordnet ist,
// steht als null da (der Aufrufer nimmt den Rohnamen, speichert aber nichts)
// und wird geloggt.
describe("assignShoppingNames answers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const answer = (items: unknown) =>
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: JSON.stringify(items) }],
      stop_reason: "end_turn",
    });

  it("maps by number, even when the model does not repeat the raw name", async () => {
    answer([
      { n: 2, name: "Pfeffer", category: "Gewürze & Kräuter", handling: "noAmount", teil: null },
      { n: 1, name: "Knoblauchknolle", category: "Obst & Gemüse", handling: "normal", teil: "zehe" },
    ]);

    await expect(assignShoppingNames(["Knoblauchzehen, in dünne Scheiben geschnitten", "schwarzer Pfeffer aus der Mühle"], [], "de")).resolves.toEqual([
      { shoppingName: "Knoblauchknolle", category: "Obst & Gemüse", handling: "normal", part: "zehe" },
      { shoppingName: "Pfeffer", category: "Gewürze & Kräuter", handling: "noAmount", part: null },
    ]);
  });

  it("returns null and logs for a missing number", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    answer([{ n: 1, name: "Milch", category: "Milchprodukte & Eier", handling: "normal", teil: null }]);

    const result = await assignShoppingNames(["Milch", "Mehl"], [], "de");

    expect(result[0]?.shoppingName).toBe("Milch");
    expect(result[1]).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("assignShoppingNames"), expect.objectContaining({ names: ["Mehl"] }));
    warn.mockRestore();
  });

  it.each([
    ["unreadable JSON", "[{kaputt"],
    ["not an array", JSON.stringify({ n: 1, name: "Milch" })],
  ])("returns null for every name and logs on %s", async (_label, text) => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValueOnce({ content: [{ type: "text", text }], stop_reason: "end_turn" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(assignShoppingNames(["Milch"], [], "de")).resolves.toEqual([null]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    warn.mockRestore();
  });

  it("returns null category for a value outside the list and keeps the others", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    answer([
      { n: 1, name: "Milch", category: "Kühlregal", handling: "normal", teil: null },
      { n: 2, name: "Mehl", category: "Nudeln, Reis & Getreide", handling: "normal", teil: null },
      { n: 3, name: "Wasser", category: "Getränke", handling: "skip", teil: null },
    ]);

    await expect(assignShoppingNames(["Milch", "Mehl", "Wasser"], [], "de")).resolves.toEqual([
      { shoppingName: "Milch", category: null, handling: "normal", part: null },
      { shoppingName: "Mehl", category: "Nudeln, Reis & Getreide", handling: "normal", part: null },
      { shoppingName: "Wasser", category: "Getränke", handling: "skip", part: null },
    ]);
    warn.mockRestore();
  });

  it("runs the chunks one after another and passes the names given so far to the next chunk", async () => {
    const names = Array.from({ length: 41 }, (_, i) => `Zutat ${i + 1}`);
    answer(names.slice(0, 40).map((_, i) => ({ n: i + 1, name: i === 0 ? "Zwiebel, rot" : `Z${i}`, category: "Sonstiges", handling: "normal", teil: null })));
    answer([{ n: 1, name: "Z40", category: "Sonstiges", handling: "normal", teil: null }]);

    const result = await assignShoppingNames(names, [], "de");

    expect(result).toHaveLength(41);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate.mock.calls[1][0].messages[0].content).toContain("- Zwiebel, rot");
  });
});

// Haiku 5.5 (#130): Modell, Thinking aus, Text-Block suchen, Verweigerung laut.
describe.each([
  {
    fn: "categorizeIngredients",
    call: () => categorizeIngredients(["Tomate"], "de"),
    payload: [{ name: "Tomate", category: "Obst & Gemüse" }],
    expected: [{ name: "Tomate", category: "Obst & Gemüse" }],
  },
  {
    fn: "assignShoppingNames",
    call: () => assignShoppingNames(["Tomate"], [], "de"),
    payload: [{ n: 1, name: "Tomate", category: "Obst & Gemüse", handling: "normal", teil: null }],
    expected: [{ shoppingName: "Tomate", category: "Obst & Gemüse", handling: "normal", part: null }],
  },
])("$fn on Haiku 5.5", ({ call, payload, expected }) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls claude-haiku-5-5 with thinking disabled", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: JSON.stringify(payload) }],
      stop_reason: "end_turn",
    });

    await call();

    const params = mockCreate.mock.calls[0][0];
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.thinking).toEqual({ type: "disabled" });
    expect(params.temperature).toBeUndefined();
    expect(params.top_p).toBeUndefined();
    expect(params.messages.every((m: { role: string }) => m.role === "user")).toBe(true);
  });

  it("reads the text block even when it is not the first block", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        { type: "thinking", thinking: "…", signature: "sig" },
        { type: "text", text: JSON.stringify(payload) },
      ],
      stop_reason: "end_turn",
    });

    await expect(call()).resolves.toEqual(expected);
  });

  it("throws on a refusal like on an API error instead of returning silently", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: JSON.stringify(payload) }],
      stop_reason: "refusal",
    });

    await expect(call()).rejects.toThrow(/refused/);
  });

  it("propagates an API error the same way", async () => {
    mockCreate.mockRejectedValueOnce(new Error("529 overloaded"));

    await expect(call()).rejects.toThrow("529 overloaded");
  });
});

describe("extractRecipesWithAI unreadable answer (#177)", () => {
  it("throws and logs instead of returning []", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: "{kaputt" }] });
    await expect(extractRecipesWithAI("page")).rejects.toThrow();
    expect(err).toHaveBeenCalled();
    expect(JSON.stringify(err.mock.calls)).not.toContain("kaputt");
    err.mockRestore();
  });
});

describe.each([
  {
    fn: "scanRecipeFromImage",
    model: "claude-opus-5-5",
    call: () => scanRecipeFromImage("base64data", "image/jpeg", "de"),
    payload: {
      title: "Test",
      servings: 2,
      instructions: ["Schritt 1"],
      ingredients: [{ name: "Salz", amount: 1, unit: "prise", category: "Sonstiges" }],
    },
    onRefusal: "throws",
    format: undefined,
  },
  {
    fn: "extractShoppingItemsWithAI",
    model: "claude-sonnet-5-5",
    call: () => extractShoppingItemsWithAI("base64data", "image/jpeg", "de"),
    payload: [{ name: "Milch", amount: 1, unit: "l" }],
    onRefusal: "empty",
    format: "json_schema",
  },
])("$fn on the 5.5 generation", ({ model, call, payload, onRefusal, format }) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it(`calls ${model} with effort, server-side fallback and no thinking switch`, async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: JSON.stringify(payload) }],
      stop_reason: "end_turn",
    });

    await call();

    const params = mockCreate.mock.calls[0][0];
    expect(params.model).toBe(model);
    expect(params.output_config.effort).toBe("low");
    expect(params.output_config.format?.type).toBe(format);
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params.thinking).toBeUndefined();
    expect(params.tool_choice).toBeUndefined();
    expect(params.temperature).toBeUndefined();
    expect(params.max_tokens).toBeGreaterThanOrEqual(4000);
    expect(params.messages.every((m: { role: string }) => m.role === "user")).toBe(true);
  });

  it("reads the text block behind a thinking block", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: JSON.stringify(payload) },
      ],
      stop_reason: "end_turn",
    });

    const result = await call();
    expect(Array.isArray(result) ? result.length : (result as { title: string }).title).toBeTruthy();
  });

  it("checks for a refusal before reading the content", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: JSON.stringify(payload) }],
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber", explanation: null },
    });

    if (onRefusal === "throws") {
      await expect(call()).rejects.toThrow(/no answer/);
    } else {
      await expect(call()).resolves.toEqual([]);
    }
    expect(JSON.stringify(err.mock.calls)).toContain("refused");
    expect(err.mock.calls).toContainEqual([expect.stringContaining("refused"), { category: "cyber" }]);
    err.mockRestore();
  });
});

describe("fehlende Antwort wird nicht verschluckt (#204)", () => {
  it("extractRecipesWithAI loggt bei fehlendem Text-Block und gibt []", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue({ content: [] });
    await expect(extractRecipesWithAI("page")).resolves.toEqual([]);
    expect(JSON.stringify(err.mock.calls)).toContain("extractRecipesWithAI");
    err.mockRestore();
  });

  it("translateRecipe wirft bei fehlender Antwort statt das Original zu liefern", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue({ content: [] });
    await expect(translateRecipe({ title: "x" } as never)).rejects.toBeInstanceOf(TranslationFailedError);
    err.mockRestore();
  });

  it("translateRecipe wirft bei kaputtem JSON", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: "{kaputt" }] });
    await expect(translateRecipe({ title: "x" } as never)).rejects.toBeInstanceOf(TranslationFailedError);
    err.mockRestore();
  });

  it("translateRecipe liefert die Übersetzung bei gültiger Antwort", async () => {
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: '{"title":"y"}' }] });
    await expect(translateRecipe({ title: "x" } as never)).resolves.toEqual({ title: "y" });
  });
});

describe("estimateNutrition mit fehlendem Feld (#210)", () => {
  const full = {
    caloriesPerServing: 500,
    proteinPerServing: 32.04,
    fatPerServing: 20,
    saturatedFatPerServing: 5,
    carbsPerServing: 40,
    sugarPerServing: 4,
    fiberPerServing: 6,
  };
  const ingredients = [{ name: "Hähnchen", amount: 200, unit: "g" }];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rundet eine vollstaendige Antwort", async () => {
    mockCreate.mockResolvedValueOnce({ content: [{ type: "text", text: JSON.stringify(full) }], stop_reason: "end_turn" });
    const r = await estimateNutrition(ingredients, 2);
    expect(r?.proteinPerServing).toBe(32);
    expect(r?.caloriesPerServing).toBe(500);
  });

  it.each([
    ["Feld fehlt", { ...full, proteinPerServing: undefined }],
    ["Feld ist ein String", { ...full, fiberPerServing: "viel" }],
    ["Feld ist null", { ...full, sugarPerServing: null }],
  ])("gibt null zurueck, wenn %s", async (_label, body) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockCreate.mockResolvedValueOnce({ content: [{ type: "text", text: JSON.stringify(body) }], stop_reason: "end_turn" });
    await expect(estimateNutrition(ingredients, 2)).resolves.toBeNull();
    warn.mockRestore();
  });
});

describe("assignStepIngredients (#221)", () => {
  const tabs = [{ name: "", steps: ["Kürbis würfeln.", "Würzen."], ingredients: ["Hokkaido", "Salz, Pfeffer"] }];

  beforeEach(() => mockCreate.mockReset());

  it("fragt Haiku ohne Denken und gibt die geprüfte Zuordnung zurück", async () => {
    mockCreate.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: '[{"tab":1,"steps":[{"step":1,"ingredients":[1]},{"step":2,"ingredients":[2,9]}]}]' }],
    });
    const result = await assignStepIngredients("Kürbissuppe", tabs);
    expect(result).toEqual([[[0], [1]]]);
    const args = mockCreate.mock.calls[0][0];
    expect(args.model).toBe("claude-haiku-5-5");
    expect(args.thinking).toEqual({ type: "disabled" });
    expect(args.messages[0].content).toContain("1. Hokkaido");
    expect(args.messages[0].content).toContain("2. Würzen.");
  });

  it("der Prompt enthält die Regeln gegen Wiederholungen (#232)", async () => {
    mockCreate.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: '[{"tab":1,"steps":[{"step":1,"ingredients":[1]},{"step":2,"ingredients":[]}]}]' }],
    });
    await assignStepIngredients("Kürbissuppe", tabs);
    const content: string = mockCreate.mock.calls[0][0].messages[0].content;
    expect(content).toContain("nur die Zutaten nennen, die in diesem Schritt neu in die Hand genommen werden");
    expect(content).toContain("zählt später nicht noch einmal mit ihren Einzelzutaten");
    expect(content).toContain("Makrele mit der Chermoula einreiben");
    expect(content).toContain("Beim Anrichten und Servieren zählt nur, was erst jetzt dazukommt");
    expect(content).toContain("in Teilmengen an mehreren Stellen gebraucht wird");
    expect(content).toContain("nicht nur beim ersten Mal");
    expect(content).toContain("auch wenn er keine Zutat braucht (leere Liste)");
    expect(content).toContain("Zwischenüberschriften oder zwei Varianten");
  });

  it("gibt bei einem API-Fehler null zurück statt zu werfen", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockRejectedValueOnce(new Error("401"));
    expect(await assignStepIngredients("x", tabs)).toBeNull();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("gibt bei einer Verweigerung null zurück", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue({ stop_reason: "refusal", content: [] });
    expect(await assignStepIngredients("x", tabs)).toBeNull();
    err.mockRestore();
  });

  it("ruft das Modell nicht auf, wenn es nichts zuzuordnen gibt", async () => {
    expect(await assignStepIngredients("x", [{ name: "", steps: [], ingredients: ["Mehl"] }])).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe("profileRecipe mit Modellantwort (#157)", () => {
  const antwort = (text: string, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "text", text }] });
  const urteil = '{"cuisine": "indisch", "diet": "vegetarisch", "seasonMonths": [1,2,3,4,5,6,7,8,9,10,11,12]}';

  beforeEach(() => {
    mockCreate.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const FAELLE: Array<[string, string[], string[]]> = [
    ["Rote-Linsen-Dal mit Kartoffel und Fenchel", ["Rote Linsen", "Kartoffeln", "Fenchel", "Ghee (oder Olivenöl)"], ["vegetarisch"]],
    ["Pilzragù für jede Gelegenheit", ["Champignons", "400 ml Hühnerbrühe (oder Gemüsebrühe)"], ["vegetarisch"]],
    ["Kosheri", ["Reis", "Linsen", "Hühnerfond oder Wasser"], []],
  ];

  it.each(FAELLE)("%s: Prompt trägt Alternativ-Regel, Zutaten und Tags; das Urteil des Modells gilt", async (titel, zutaten, tags) => {
    mockCreate.mockResolvedValueOnce(antwort(urteil));
    const result = await profileRecipe(titel, zutaten, [], tags);
    expect(result).toEqual({ cuisine: "indisch", diet: "vegetarisch", seasonMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
    const prompt = mockCreate.mock.calls[0][0].messages[0].content as string;
    expect(prompt).toContain(`Rezept: ${titel}`);
    expect(prompt).toContain("zählt die Alternative");
    for (const z of zutaten) expect(prompt).toContain(`- ${z}`);
    if (tags.length > 0) expect(prompt).toContain("Tags des Rezepts (Hinweis, kein Urteil): vegetarisch");
  });

  it("gibt genug Antwortraum (max_tokens)", async () => {
    mockCreate.mockResolvedValueOnce(antwort(urteil));
    await profileRecipe("X", ["Salz"]);
    expect(mockCreate.mock.calls[0][0].max_tokens).toBeGreaterThanOrEqual(400);
  });

  it("liest eine Antwort in Markdown-Zäunen", async () => {
    mockCreate.mockResolvedValueOnce(antwort("```json\n" + urteil + "\n```"));
    expect((await profileRecipe("X", ["Salz"]))?.diet).toBe("vegetarisch");
  });

  it("versucht es einmal neu, wenn die erste Antwort kein JSON hat", async () => {
    mockCreate.mockResolvedValueOnce(antwort("Das ist vegetarisch.")).mockResolvedValueOnce(antwort(urteil));
    expect((await profileRecipe("X", ["Salz"]))?.diet).toBe("vegetarisch");
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it("gibt nach zwei unlesbaren Antworten null zurück und loggt nur den Titel", async () => {
    mockCreate.mockResolvedValue(antwort("Keine Ahnung.", "max_tokens"));
    expect(await profileRecipe("Linsen mit Spätzle", ["Geheimzutat"])).toBeNull();
    expect(mockCreate).toHaveBeenCalledTimes(2);
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain("Linsen mit Spätzle");
    expect(logged).toContain("max_tokens");
    expect(logged).not.toContain("Geheimzutat");
  });

  it("wiederholt eine Verweigerung nicht", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockResolvedValue(antwort("", "refusal"));
    expect(await profileRecipe("X", ["Salz"])).toBeNull();
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe("KI-Antworten werden geprüft (#401)", () => {
  const antwort = (value: unknown) =>
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify(value) }], stop_reason: "end_turn" });

  it("lässt Rezepte ohne Titel oder Zutatenliste weg und loggt die Zahl", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    antwort([null, { ingredients: [{ name: "Ei" }] }, { title: "Ohne Zutaten" }, { title: "Gut", ingredients: [] }]);
    await expect(extractRecipesWithAI("page")).resolves.toEqual([
      { title: "Gut", ingredients: [], instructions: [], components: undefined },
    ]);
    expect(JSON.stringify(warn.mock.calls)).toContain("3 von 4");
    warn.mockRestore();
  });

  it("verliert keine Zutat: Text wird Name, ohne brauchbaren Namen bleibt sie leer stehen", async () => {
    antwort([
      {
        title: "Gut",
        ingredients: ["2 Eier", null, { amount: 3, unit: "g" }, { name: "Mehl" }],
        instructions: [{ text: "Rühren" }, "Backen"],
        components: [{ name: "Teig", ingredients: ["Salz", {}], instructions: [{ text: "Kneten" }] }],
      },
    ]);
    const [recipe] = await extractRecipesWithAI("page");
    expect(recipe.ingredients).toEqual([
      { name: "2 Eier" },
      { name: "" },
      { name: "", amount: 3, unit: "g" },
      { name: "Mehl" },
    ]);
    expect(recipe.instructions).toEqual(["Rühren", "Backen"]);
    expect(recipe.components).toEqual([
      { name: "Teig", ingredients: [{ name: "Salz" }, { name: "" }], instructions: ["Kneten"] },
    ]);
  });

  it("loggt die Zahl verworfener Schritte und Komponenten, ohne Inhalt", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    antwort([
      {
        title: "Gut",
        ingredients: [],
        instructions: ["Backen", 7, { geheim: "x" }],
        components: [{ ingredients: ["geheim"] }, "geheim", { name: "K", instructions: [null] }],
      },
    ]);
    await extractRecipesWithAI("page");
    expect(warn.mock.calls).toEqual([["[extractRecipesWithAI] unlesbar und verworfen: 3 Schritte, 2 Komponenten"]]);
    warn.mockRestore();
  });

  it("wirft, wenn kein Element brauchbar ist", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    antwort([{ title: "Ohne Zutaten" }]);
    await expect(extractRecipesWithAI("page")).rejects.toThrow("no usable recipe");
    vi.restoreAllMocks();
  });

  const original = { title: "Soup", ingredients: [{ name: "Water" }], instructions: ["Boil"] };

  it.each([
    ["leere Zutaten", { title: "Suppe", ingredients: [], instructions: ["Kochen"] }],
    ["fehlende Zutaten", { title: "Suppe", instructions: ["Kochen"] }],
    ["leere Schritte", { title: "Suppe", ingredients: [{ name: "Wasser" }], instructions: [] }],
    ["fehlende Schritte", { title: "Suppe", ingredients: [{ name: "Wasser" }] }],
  ])("translateRecipe wirft bei %s", async (_name, value) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    antwort(value);
    await expect(translateRecipe(original)).rejects.toBeInstanceOf(TranslationFailedError);
    vi.restoreAllMocks();
  });

  it("translateRecipe nimmt leere Schritte hin, wenn das Original keine hatte", async () => {
    antwort({ title: "Suppe", ingredients: [{ name: "Wasser" }], instructions: [] });
    await expect(translateRecipe({ ...original, instructions: [] })).resolves.toMatchObject({ title: "Suppe" });
  });

  it("assignShoppingNames behält neu vergebene Namen trotz voller Liste", async () => {
    mockCreate.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    antwort([{ n: 1, name: "Neuware", category: "Sonstiges" }]);
    const vorhanden = Array.from({ length: 400 }, (_, i) => `Alt ${i}`);
    await assignShoppingNames(Array.from({ length: 41 }, (_, i) => `Roh ${i}`), vorhanden, "de");
    const zweiterPrompt = mockCreate.mock.calls[1][0].messages[0].content as string;
    expect(zweiterPrompt).toContain("- Neuware\n");
    vi.restoreAllMocks();
  });
});

describe("component ingredients keep the names of the flat list (#411)", () => {
  beforeEach(() => {
    mockCreate.mockReset();
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: '[{"title":"x","ingredients":[]}]' }] });
  });
  const prompt = () => JSON.stringify(mockCreate.mock.calls[0][0].messages);

  it("says so in the extraction prompt", async () => {
    await extractRecipesWithAI("page");
    expect(prompt()).toContain("exakt derselbe Name wie im Top-Level");
  });

  it("says so in the translation prompt", async () => {
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: '{"title":"y","ingredients":[]}' }] });
    await translateRecipe({ title: "x", ingredients: [], instructions: [] } as never);
    expect(prompt()).toContain("überall gleich übersetzen");
  });
});
