import Anthropic from "@anthropic-ai/sdk";
import { UNITS, UNITS_PIPE, toUnitOrFallback, type Unit } from "./units";
import { INGREDIENT_CATEGORIES, DEFAULT_CATEGORY, type IngredientCategory } from "./categories";
import { MAIN_INGREDIENTS_MAX, parseMainIngredients } from "./kochbuch-gruppen";
import { buildProfilePrompt, parseRecipeProfile, type RecipeProfile } from "./cuisines";
import { HANDLINGS, PARTS, type Handling, type Part } from "./shopping-names";
import { parseStepAssignment, type AssignTab } from "./step-ingredients";

const client = new Anthropic();

// Alle Modelle an einer Stelle, je Aufrufstelle. Haiku 5.5 seit #130,
// Sonnet 5.5 und Opus 5.5 seit 15.11.2026.
const MODELS = {
  generateRecipe: "claude-sonnet-5-5",
  scanRecipeFromImage: "claude-opus-5-5",
  extractShoppingItems: "claude-sonnet-5-5",
  estimateNutrition: "claude-sonnet-5-5",
  assignShoppingNames: "claude-haiku-5-5",
  categorizeIngredients: "claude-haiku-5-5",
  identifyMainIngredients: "claude-haiku-5-5",
  profileRecipe: "claude-haiku-5-5",
  assignStepIngredients: "claude-haiku-5-5",
  classifyComponents: "claude-sonnet-5-5",
  extractRecipes: "claude-opus-5-5",
  translateRecipe: "claude-opus-5-5",
} as const;

type HaikuCaller =
  | "assignShoppingNames"
  | "categorizeIngredients"
  | "identifyMainIngredients"
  | "profileRecipe"
  | "assignStepIngredients";
type ThinkingCaller = Exclude<keyof typeof MODELS, HaikuCaller>;

// Opus 5.5 und Sonnet 5.5 denken immer mit; ausschalten geht nicht (400).
// effort ist der einzige Regler. "low" reicht fuer diese Extraktions- und
// Formataufgaben, gemessen am 15.11.2026 gegen Opus 4.7 / Sonnet 4.6.
// Das Denken zaehlt in max_tokens mit, daher die groesseren Grenzen unten.
const EFFORT: Record<ThinkingCaller, "low" | "medium"> = {
  generateRecipe: "low",
  scanRecipeFromImage: "low",
  extractShoppingItems: "low",
  estimateNutrition: "low",
  classifyComponents: "low",
  extractRecipes: "low",
  translateRecipe: "low",
};

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

// Structured outputs nur fuer die Sonnet-Aufrufe: Ohne Schema schrieb Sonnet 5.5
// bei effort "low" seine Rechnung gelegentlich als Text vor das JSON
// (Naehrwerte, Messung 15.11.2026), und JSON.parse scheiterte. Opus 5.5 lieferte
// ohne Schema in allen Laeufen sauberes JSON, mit Schema dagegen bei der
// Uebersetzung in 3 von 12 Laeufen leere Zutaten- und Schrittlisten. Deshalb
// laufen scan, extract und translate ohne Schema. Die Validierung im Code bleibt.
type JsonSchema = Record<string, unknown>;
const str = { type: "string" };
const num = { type: "number" };
const strList = { type: "array", items: str };
const obj = (properties: Record<string, unknown>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (items: unknown): JsonSchema => ({ type: "array", items });
const unitEnum = { type: "string", enum: [...UNITS] };

/** Goes into every prompt that reads or writes ingredients with a unit (#425). */
export const SPRIG_RULE =
  'Sprigs and stems of a herb (German: Zweig, Zweige, Stiel, Stiele, Stängel) have the unit "zweig" or "stiel", never "bund". ' +
  'The name then holds the herb only: "8 Thymianzweige" is amount 8, unit "zweig", name "Thymian".';
const categoryEnum = { type: "string", enum: [...INGREDIENT_CATEGORIES] };

const RECIPE_FIELDS = {
  title: str,
  description: str,
  servings: num,
  prepTime: num,
  cookTime: num,
  instructions: strList,
  ingredients: list(obj({ name: str, amount: num, unit: unitEnum, category: categoryEnum })),
  tags: strList,
};
const SCHEMAS = {
  generateRecipe: obj(RECIPE_FIELDS),
  extractShoppingItems: list(obj({ name: str, amount: num, unit: unitEnum })),
  estimateNutrition: obj({
    caloriesPerServing: num,
    proteinPerServing: num,
    fatPerServing: num,
    saturatedFatPerServing: num,
    carbsPerServing: num,
    sugarPerServing: num,
    fiberPerServing: num,
  }),
  classifyComponents: list(obj({ name: str, ingredientIndices: list({ type: "integer" }) })),
} satisfies Partial<Record<ThinkingCaller, JsonSchema>>;

// Gemeinsamer Aufruf fuer Opus 5.5 und Sonnet 5.5. Lehnt ein Sicherheits-
// filter ab, versucht die API selbst ein Ersatzmodell (fallbacks "default").
// Bleibt es bei der Ablehnung, kommt null zurueck wie bei einer Antwort ohne
// Text; jede Aufrufstelle behandelt das wie bisher eine leere Antwort.
async function askClaude(
  caller: ThinkingCaller,
  maxTokens: number,
  messages: Anthropic.Beta.Messages.BetaMessageParam[],
  schema?: JsonSchema
): Promise<string | null> {
  const response = await client.beta.messages.create({
    model: MODELS[caller],
    max_tokens: maxTokens,
    output_config: schema
      ? { effort: EFFORT[caller], format: { type: "json_schema", schema } }
      : { effort: EFFORT[caller] },
    fallbacks: "default",
    betas: [FALLBACK_BETA],
    messages,
  });
  if (response.stop_reason === "refusal") {
    console.error(`[${caller}] model refused the request`, {
      category:
        response.stop_details?.type === "refusal" ? (response.stop_details.category ?? null) : null,
    });
    return null;
  }
  if (response.stop_reason === "max_tokens") {
    console.error(`[${caller}] answer cut off at max_tokens`, { maxTokens });
  }
  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text : null;
}

// Haiku 5.5 denkt standardmaessig und kann vor dem Text einen Thinking-Block
// liefern. Deshalb den ersten Text-Block suchen statt content[0] zu lesen.
// Eine Verweigerung hat kein serverseitiges Fallback; sie wird geworfen wie
// ein API-Fehler, damit sie nicht still als leeres Ergebnis durchgeht.
function textFromHaikuResponse(response: Anthropic.Message, caller: string): string {
  if (response.stop_reason === "refusal") {
    throw new Error(`[${caller}] model refused the request`);
  }
  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text : "[]";
}


const CATEGORY_LIST = INGREDIENT_CATEGORIES.join("|");

// #134: Frische Kräuter liegen im Supermarkt beim Gemüse, getrocknete im Gewürzregal.
// Gilt für beide Prompts, die Kategorien vergeben, sonst überschreibt "Liste generieren"
// (normalizeIngredientNames) die Kategorie, die "neu einsortieren" gesetzt hat.
const HERB_CATEGORY_RULE = `- Frische Kräuter gehören zu "Obst & Gemüse" — erkennbar an Bund, Topf, "frisch" oder "-grün", z. B. "Basilikum, frisch", "Koriandergrün", "1 Bund Petersilie", "Schnittlauch". Getrocknete Kräuter und Gewürze gehören zu "Gewürze & Kräuter", z. B. "Oregano, getrocknet", "Kreuzkümmelsamen", "getrocknete Chilischote"`;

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
  hasPhoto?: boolean;
  photoRegion?: { x: number; y: number; w: number; h: number };
  pageRotation?: 0 | 90 | 180 | 270;
};

// Strip markdown code block wrappers from AI responses
export function stripMarkdownCodeBlock(text: string): string {
  return text.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
}

// Lenient key for matching AI-returned strings back to known values
const normalizeForMatch = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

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
    ingredients: (d.ingredients as Record<string, unknown>[]).map((ing) => ({
      name: typeof ing.name === "string" ? ing.name : "Unbekannt",
      amount: typeof ing.amount === "number" ? ing.amount : 1,
      unit: toUnitOrFallback(ing.unit, "validateGeneratedRecipe"),
      category:
        typeof ing.category === "string" &&
        (INGREDIENT_CATEGORIES as readonly string[]).includes(ing.category)
          ? ing.category
          : DEFAULT_CATEGORY,
    })),
    tags,
    hasPhoto: typeof d.hasPhoto === "boolean" ? d.hasPhoto : undefined,
    photoRegion: (
      d.photoRegion &&
      typeof (d.photoRegion as Record<string, unknown>).x === "number" &&
      typeof (d.photoRegion as Record<string, unknown>).y === "number" &&
      typeof (d.photoRegion as Record<string, unknown>).w === "number" &&
      typeof (d.photoRegion as Record<string, unknown>).h === "number"
    ) ? (d.photoRegion as { x: number; y: number; w: number; h: number }) : undefined,
    pageRotation:
      d.pageRotation === 90 || d.pageRotation === 180 || d.pageRotation === 270 ? d.pageRotation : 0,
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

  const text = await askClaude("generateRecipe", 8000, [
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
  "ingredients": [{"name": "string", "amount": number, "unit": "${UNITS_PIPE}", "category": "${CATEGORY_LIST}"}],
  "tags": ["tag1", "tag2"]
}

${SPRIG_RULE}`,
      },
  ], SCHEMAS.generateRecipe);

  if (text === null) throw new Error("[generateRecipe] no answer from model");
  const cleaned = stripMarkdownCodeBlock(text);
  const parsed = JSON.parse(cleaned);
  return validateGeneratedRecipe(parsed);
}

const SCAN_SCHEMA = `{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (Minuten, schätzen wenn nicht angegeben),
  "cookTime": number (Minuten, schätzen wenn nicht angegeben),
  "instructions": ["schritt 1", "schritt 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "${UNITS_PIPE}", "category": "CATEGORY"}],
  "tags": ["tag1", "tag2"],
  "hasPhoto": boolean (true wenn ein Foto des fertigen Gerichts sichtbar ist, nicht nur Text oder leeres Papier),
  "photoRegion": { "x": number, "y": number, "w": number, "h": number } (nur wenn hasPhoto true — Koordinaten des Gericht-Fotos in Prozent 0-100 des Originalbilds, x/y = linke obere Ecke, w/h = Breite/Höhe. WICHTIG: Schneide SO ENG wie möglich um das eigentliche Gericht — KEIN Buchrand, KEIN Tisch, KEIN Whitespace außerhalb des Fotos. Wenn die Buchseite mehrere Fotos zeigt, wähle das größte/zentralste. Wenn das Foto selbst viel leeren Tellerrand zeigt, ist das ok — den Rand des Fotos meine ich, nicht den Tellerrand.),
  "pageRotation": 0 | 90 | 180 | 270 (Grad im Uhrzeigersinn, um die du das Bild drehen müsstest, damit die Schrift normal lesbar steht. 0 = bereits aufrecht. Beispiel: Buch liegt flach, Schrift läuft von unten nach oben → 90)
}`;

export async function scanRecipeFromImage(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png" | "image/webp",
  language: string
): Promise<GeneratedRecipe> {
  const langName = language === "de" ? "Deutsche" : "Englische";
  const schema = SCAN_SCHEMA.replace("CATEGORY", CATEGORY_LIST);

  const text = await askClaude("scanRecipeFromImage", 8000, [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
          {
            type: "text",
            text: `Du siehst ein Foto einer Rezeptseite aus einem Kochbuch oder einer Zeitschrift.
Extrahiere das Rezept so vollständig und exakt, dass jemand es anhand deiner Ausgabe nachkochen kann.
Übersetze ins ${langName} falls nötig.

WICHTIG — das Foto kann gedreht sein (Buch liegt flach, Seite seitwärts):
- Erkenne die Leserichtung an der Schrift und rotiere das Bild mental.
- Lies auch in diesem Fall sorgfältig jede Zeile.

Beschreibung — Regel:
- Schreibe 1–2 eigene Sätze die das Gericht zusammenfassen: was ist es, was macht es besonders. Eigene Worte, kein Zitat aus dem Buchtext (auch keine teilweisen). Wenn der Buchtext einen schönen Kerngedanken enthält ("heilende Wirkung", "Großmutters Rezept", "ligurische Spezialität"), nimm den auf, aber formuliere selbst.

Zutaten — strikte Regeln:
- Lies JEDE einzelne Position der Zutatenliste der Reihe nach. Auch sehr kurze ("Salz", "Pfeffer") zählen.
- Erfinde keine Zutat, die nicht auf der Seite steht (auch wenn sie für das Rezept logisch wäre).
- Lass keine Position weg — wenn etwas unleserlich ist, übernimm was du siehst, schätze nicht aus dem Kontext.
- Mengen exakt übernehmen — keine Rundung, keine Schätzung, wenn das Original eine Zahl angibt.
- **Wenn eine separate Zutatenliste existiert, übernimm AUSSCHLIESSLICH was dort steht.** Ergänze NICHTS aus dem Anleitungstext — auch nicht Brühen, Wasser, oder andere Flüssigkeiten. Solche Mengen im Anleitungstext sind oft Zwischenergebnisse (z.B. "1,7 l Brühe entsteht beim Kochen"), nicht Einkaufszutaten.
- Vorsicht bei Brüchen wie "1 ½ l", "1 1/3 l" — lies sorgfältig, das sind häufige OCR-Fehlerquellen.

Anleitung — Regeln:
- Lies die Schritte in der Reihenfolge wie sie auf der Seite stehen (von oben nach unten; bei Spalten-Layout erst linke Spalte, dann rechte).
- Jeder Schritt ist eine vollständige, eigenständige Aktion in nachkochbarer Reihenfolge.
- Erfinde keine Schritte. Übernimm bei Abschnitten was lesbar ist.
- Zeitangaben präzise übernehmen — keine Halluzinationen wie "8 bis 9,5 Std." aus Lesefehlern.

${SPRIG_RULE}

Antworte NUR mit einem JSON-Objekt exakt nach diesem Schema (kein Markdown, keine Erklärung):
${schema}`,
          },
        ],
      },
  ]);

  if (text === null) throw new Error("[scanRecipeFromImage] no answer from model");
  const parsed = JSON.parse(stripMarkdownCodeBlock(text));
  return validateGeneratedRecipe(parsed);
}

export type ScrapedRecipeResult = {
  title: string;
  description?: string;
  servings?: number;
  prepTime?: number;
  cookTime?: number;
  instructions: string[];
  ingredients: Array<{ name: string; amount?: number; unit?: string }>;
  components?: Array<{
    name: string;
    ingredients: Array<{ name: string; amount?: number; unit?: string }>;
    instructions: string[];
  }>;
  imageUrl?: string;
};

export type ScannedShoppingItem = {
  name: string;
  amount: number;
  unit: Unit;
};

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function extractShoppingItemsWithAI(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png" | "image/webp",
  language: string
): Promise<ScannedShoppingItem[]> {
  const text = await askClaude("extractShoppingItems", 4000, [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: mediaType, data: imageBase64 },
          },
          {
            type: "text",
            text: `This is a handwritten shopping list — handwriting may be imperfect, interpret charitably.
Extract all items from this list. Return a JSON array.
Each item: { "name": string, "amount": number, "unit": "${UNITS_PIPE}" }

German abbreviations to recognize:
- Fl. = Flasche → unit "stueck"
- Pkg. / Pck. = Packung → unit "packung"
- Stk. / St. = Stück → unit "stueck"
- EL = Esslöffel → unit "el"
- TL = Teelöffel → unit "tl"
- Gl. = Glas → unit "stueck"
- Bch. = Becher → unit "stueck"

Fractions: ½ = 0.5, ¼ = 0.25, ¾ = 0.75

${SPRIG_RULE}

Ignore crossed-out or struck-through items.
If amount is not recognizable, use 1. If unit is not recognizable, use "stueck".
${language === "de" ? "Use German item names." : "Use English item names."}
Respond ONLY with a valid JSON array (no markdown, no explanation). If no items found, return [].`,
          },
        ],
      },
  ], SCHEMAS.extractShoppingItems);

  if (text === null) return [];
  const cleaned = stripMarkdownCodeBlock(text);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    console.error("[extractShoppingItemsWithAI] JSON parse failed", { error: String(err), length: cleaned.length });
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  return (parsed as Record<string, unknown>[]).map((item) => ({
    name: typeof item.name === "string" ? item.name : "Unbekannt",
    amount: typeof item.amount === "number" && item.amount > 0 ? item.amount : 1,
    unit: toUnitOrFallback(item.unit, "extractShoppingItemsWithAI"),
  }));
}

export type NutritionEstimate = {
  caloriesPerServing: number;
  proteinPerServing: number;
  fatPerServing: number;
  saturatedFatPerServing: number;
  carbsPerServing: number;
  sugarPerServing: number;
  fiberPerServing: number;
};

function roundOne(n: number): number {
  return Math.round(n * 10) / 10;
}

export async function estimateNutrition(
  ingredients: { name: string; amount: number; unit: string }[],
  servings: number
): Promise<NutritionEstimate | null> {
  try {
    if (servings <= 0) return null;

    const ingredientLines = ingredients
      .map((i) => `- ${i.amount} ${i.unit} ${i.name}`)
      .join("\n");

    const text = await askClaude("estimateNutrition", 2000, [
        {
          role: "user",
          content: `Schätze die Nährwerte pro Portion für dieses Rezept mit ${servings} Portionen.

Zutaten:
${ingredientLines}

Antworte NUR mit einem JSON-Objekt (kein Markdown, keine Erklärung):
{
  "caloriesPerServing": number,
  "proteinPerServing": number,
  "fatPerServing": number,
  "saturatedFatPerServing": number,
  "carbsPerServing": number,
  "sugarPerServing": number,
  "fiberPerServing": number
}

Alle Werte in kcal bzw. Gramm, auf eine Dezimalstelle gerundet.`,
        },
    ], SCHEMAS.estimateNutrition);

    if (text === null) return null;
    const cleaned = stripMarkdownCodeBlock(text);
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;

    // Ein fehlendes oder nicht numerisches Feld macht die ganze Antwort
    // unbrauchbar (#210): sie gilt wie keine Antwort, der Aufrufer laesst den
    // gespeicherten Wert stehen. Eine 0 als Ersatz wuerde einen echten Wert
    // ueberschreiben und syncProteinreichTag den Tag zu Unrecht entfernen lassen.
    const keys = [
      "caloriesPerServing",
      "proteinPerServing",
      "fatPerServing",
      "saturatedFatPerServing",
      "carbsPerServing",
      "sugarPerServing",
      "fiberPerServing",
    ] as const;
    const bad = keys.filter((k) => typeof parsed[k] !== "number" || !Number.isFinite(parsed[k]));
    if (bad.length > 0) {
      console.warn(`[ai] estimateNutrition: Antwort ohne brauchbare Zahl fuer ${bad.join(", ")} — verworfen`);
      return null;
    }
    const n = (k: (typeof keys)[number]) => roundOne(parsed[k] as number);
    return {
      caloriesPerServing: n("caloriesPerServing"),
      proteinPerServing: n("proteinPerServing"),
      fatPerServing: n("fatPerServing"),
      saturatedFatPerServing: n("saturatedFatPerServing"),
      carbsPerServing: n("carbsPerServing"),
      sugarPerServing: n("sugarPerServing"),
      fiberPerServing: n("fiberPerServing"),
    };
  } catch (err) {
    // Nicht stillschweigend verwerfen: die Naehrwerte laufen als
    // Hintergrundarbeit nach der Antwort, ein Fehlschlag ist also sonst
    // von aussen ununterscheidbar von "hat sich nichts geaendert". Genau
    // daran haben wir am 2026-09-13 eine Stunde gesucht.
    console.error("[ai] estimateNutrition fehlgeschlagen:", err);
    return null;
  }
}

export type ShoppingNameAssignment = {
  shoppingName: string;
  // null: die Antwort hatte keine brauchbare Kategorie (Wert außerhalb der
  // Liste). Der Aufrufer lässt dann die gespeicherte Kategorie stehen (#195).
  category: IngredientCategory | null;
  handling: Handling;
  part: Part | null;
};

const ASSIGN_CHUNK_SIZE = 40;
// Mehr vorhandene Namen schickt der Prompt nicht mit; die Liste einer Familie
// bleibt weit darunter.
const EXISTING_NAMES_MAX = 400;

/**
 * Ordnet jeden Rohnamen einem Einkaufsnamen zu (#370). Das Modell urteilt nur
 * über Namen, Kategorie und zwei Merkmale (Wasser/Salz/Pfeffer, Zehe/Knolle);
 * alle Mengen rechnet der Code. Die Antwort kommt über die Nummer der Zeile,
 * nicht über den zurückgegebenen Text: Ein abgewandelter Rohname fiel früher
 * still auf den Rohnamen zurück.
 *
 * Das Ergebnis hat so viele Einträge wie `names`. `null` heißt: keine
 * brauchbare Antwort für diese Zeile (Nummer fehlt, Antwort unlesbar). Der
 * Aufrufer nimmt dann den Rohnamen, speichert das aber nicht. Jeder Rückfall
 * steht im Log.
 *
 * Die Blöcke laufen nacheinander und bekommen die bisher vergebenen Namen
 * mit; unabhängige Blöcke vergaben für dieselbe Ware verschiedene Namen.
 */
export async function assignShoppingNames(
  names: string[],
  existingNames: string[],
  language: string
): Promise<(ShoppingNameAssignment | null)[]> {
  const out: (ShoppingNameAssignment | null)[] = [];
  // Neu vergebene Namen stehen vorn, damit die Grenze im Prompt sie nicht abschneidet.
  const assigned = new Set<string>();
  for (let i = 0; i < names.length; i += ASSIGN_CHUNK_SIZE) {
    const chunk = names.slice(i, i + ASSIGN_CHUNK_SIZE);
    const result = await assignChunk(chunk, [...new Set([...assigned, ...existingNames])], language);
    for (const r of result) if (r) assigned.add(r.shoppingName);
    out.push(...result);
  }
  return out;
}

async function assignChunk(
  names: string[],
  existingNames: string[],
  language: string
): Promise<(ShoppingNameAssignment | null)[]> {
  const existing = existingNames.slice(0, EXISTING_NAMES_MAX);
  const response = await client.messages.create({
    model: MODELS.assignShoppingNames,
    max_tokens: 4000,
    thinking: { type: "disabled" },
    messages: [
      {
        role: "user",
        content: `Du bist ein Einkaufslisten-Assistent. Ordne jeder Zutat aus einem Rezept den Namen zu, unter dem sie auf der Einkaufsliste stehen soll. Du urteilst nur über Namen, Kategorie und zwei Merkmale. Mengen und Einheiten kennst du nicht und rechnest nichts.

Regeln für den Einkaufsnamen:
- Der Einkaufsname ist die Ware, wie man sie im Laden kauft, im Singular: "Tomaten" → "Tomate", "Eier" → "Ei".
- Weglassen: Größe ("große", "kleine", "mittelgroße"), Schnitt und Zubereitung, also wie die Ware geschnitten oder zubereitet wird ("in Scheiben geschnitten", "fein gewürfelt", "grob gehackt", "in Stücke gesägt", "Zehen halbiert"), Zusätze und Hinweise ("aus der Mühle", "frisch gemahlen", "für die Sauce", "nach Geschmack", "kochend heiß"), Qualitätsangaben ("beste", "extra nativ", "hochwertig").
  - "große Zwiebeln, in Scheiben geschnitten" → "Zwiebel"
  - "Bestes Olivenöl (für die Sauce)" → "Olivenöl"
  - "frisch gemahlener schwarzer Pfeffer" → "Pfeffer"
- Beibehalten: Fleisch- und Fischstücke wie Hachse, Schulter, Keule, Brust, Filet, Hüfte, Kotelett. Das ist die Ware, kein Schnitt: "Lammhachsen, in Stücke gesägt" → "Lammhachse", "Rinderhüfte in Scheiben" → "Rinderhüfte", "Hähnchenbrustfilet, gewürfelt" → "Hähnchenbrustfilet".
- Bei Alternativen ("A oder B") gilt die erste Ware: "Lammhachsen (6 ganze) oder 1 Lammschulter mit Knochen, küchenfertig, in 6 Stücke gesägt" → "Lammhachse".
- Beibehalten: Sorte und Produktform. Rote und weiße Zwiebeln sind verschiedene Waren, ebenso frisch und verarbeitet:
  - "Kleine rote Zwiebel, fein gewürfelt" → "Zwiebel, rot"
  - "Dosentomaten", "Tomatendose" → "Dosentomaten" (NICHT "Tomate")
  - "Kichererbsen (Dose)" → "Kichererbsen (Dose)"
  - Tiefkühlprodukte, Konserven, eingelegte Zutaten behalten ihre Produktform im Namen
  - Kräuter: "frisch" bzw. "getrocknet" bleibt im Namen ("Basilikum, frisch", "Oregano, getrocknet"); "frisches Koriandergrün, grob gehackt" → "Koriandergrün, frisch"
- Dieselbe Ware bekommt immer denselben Namen, auch innerhalb dieser Anfrage. Steht die Ware schon unter den vorhandenen Einkaufsnamen, nimm diesen Namen Zeichen für Zeichen, ohne ihn zu ändern. Einen neuen Namen vergibst du nur, wenn keiner passt.
- ${language === "de" ? "Deutsche" : "English"} Bezeichnungen verwenden
- Weise jede Zutat einer Kategorie zu (NUR diese verwenden): ${CATEGORY_LIST}
${HERB_CATEGORY_RULE}

Merkmal "handling":
- "skip": Wasser, das nur Zutat zum Kochen ist ("kochend heißes Wasser", "Wasser (nach Geschmack)", "Eiswasser"). Wasser kommt nicht auf die Einkaufsliste. Eigene Waren mit "Wasser" im Namen sind "normal": "Kokoswasser", "Rosenwasser", "Orangenblütenwasser", "Mineralwasser".
- "noAmount": Salz oder Pfeffer als Würze, auch mit Zusatz wie "Meersalz", "schwarz", "aus der Mühle". Der Einkaufsname ist dann "Salz" bzw. "Pfeffer" ("Meersalz" → "Salz", "schwarzer Pfeffer aus der Mühle" → "Pfeffer"). Die Zutat steht einmal ohne Menge auf der Liste. Eigene Waren sind "normal" und behalten ihren Namen: "Cayennepfeffer", "Pfefferkörner, rosa", "Selleriesalz", "Zitronenpfeffer", "Salzzitronen".
- "normal": alles andere.

Merkmal "teil" (nur für Knoblauch, sonst null):
- "zehe": die Zutat zählt einzelne Zehen ("Knoblauchzehen, in dünne Scheiben geschnitten", "Knoblauchzehe"). Der Einkaufsname ist die ganze Knolle: "${language === "de" ? "Knoblauchknolle" : "Garlic bulb"}".
- "ganz": die Zutat zählt ganze Knollen ("kleine Knoblauchknollen, Zehen halbiert", "Knoblauchknolle"). Gleicher Einkaufsname.

Vorhandene Einkaufsnamen:
${existing.length > 0 ? existing.map((n) => `- ${n}`).join("\n") : "(noch keine)"}

Zutaten:
${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}

Antworte NUR mit einem JSON-Array (kein Markdown, keine Erklärung), ein Eintrag je Zutat, "n" ist die Nummer der Zutat:
[{"n": 1, "name": "Tomate", "category": "Obst & Gemüse", "handling": "normal", "teil": null}]`,
      },
    ],
  });

  const text = textFromHaikuResponse(response, "assignShoppingNames");
  const cleaned = stripMarkdownCodeBlock(text);
  const fallback = () => names.map(() => null);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (e) {
    console.error("[assignShoppingNames] JSON parse failed, Rohnamen bleiben stehen", {
      stopReason: response.stop_reason,
      count: names.length,
      textLen: text.length,
      tail: text.slice(-200),
      err: e instanceof Error ? e.message : String(e),
    });
    return fallback();
  }

  if (!Array.isArray(parsed)) {
    console.error("[assignShoppingNames] response not an array, Rohnamen bleiben stehen", {
      stopReason: response.stop_reason,
    });
    return fallback();
  }

  const categoryByKey = new Map(
    INGREDIENT_CATEGORIES.map((c) => [normalizeForMatch(c), c] as const)
  );
  const byNumber = new Map<number, ShoppingNameAssignment>();
  const unmatched: string[] = [];
  for (const item of parsed as Record<string, unknown>[]) {
    if (!item || typeof item !== "object") continue;
    const n = Number(item.n);
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!Number.isInteger(n) || n < 1 || n > names.length || !name || byNumber.has(n)) continue;
    let category: IngredientCategory | null = null;
    if (typeof item.category === "string") {
      const matched = categoryByKey.get(normalizeForMatch(item.category));
      if (matched) category = matched;
      else unmatched.push(item.category);
    }
    const handling = HANDLINGS.find((h) => h === item.handling) ?? "normal";
    const part = PARTS.find((p) => p === item.teil) ?? null;
    byNumber.set(n, { shoppingName: name, category, handling, part });
  }
  if (unmatched.length > 0) {
    console.warn("[assignShoppingNames] unmapped categories", unmatched);
  }

  const missing = names.filter((_, i) => !byNumber.has(i + 1));
  if (missing.length > 0) {
    console.warn("[assignShoppingNames] keine Antwort fuer Nummer, Rohname bleibt stehen und wird nicht gespeichert", {
      count: missing.length,
      names: missing,
    });
  }
  return names.map((_, i) => byNumber.get(i + 1) ?? null);
}

export type CategorizedIngredient = {
  name: string;
  category: IngredientCategory;
};

const CATEGORIZE_CHUNK_SIZE = 40;

// Assigns a shopping category to each name without touching the names themselves.
// Used by the shopping list refresh to re-sort items whose category is stale or
// was never assigned (manually added and scanned items default to the fallback category).
// Names the AI does not return — or returns with an unknown category — are simply
// omitted from the result so the caller keeps the existing category.
export async function categorizeIngredients(
  names: string[],
  language: string
): Promise<CategorizedIngredient[]> {
  if (names.length === 0) return [];

  if (names.length > CATEGORIZE_CHUNK_SIZE) {
    const chunks: string[][] = [];
    for (let i = 0; i < names.length; i += CATEGORIZE_CHUNK_SIZE) {
      chunks.push(names.slice(i, i + CATEGORIZE_CHUNK_SIZE));
    }
    const results = await Promise.all(chunks.map((c) => categorizeIngredients(c, language)));
    return results.flat();
  }

  const response = await client.messages.create({
    model: MODELS.categorizeIngredients,
    max_tokens: 4000,
    thinking: { type: "disabled" },
    messages: [
      {
        role: "user",
        content: `Du bist ein Einkaufslisten-Assistent. Ordne jede Zutat der Warengruppe zu, in der sie im Supermarkt zu finden ist.

Regeln:
- Verwende AUSSCHLIESSLICH diese Kategorien: ${CATEGORY_LIST}
- Gib jeden Namen exakt so zurück wie er unten steht — nicht umbenennen, nicht übersetzen, nicht in den Singular setzen
- Achte auf die Verarbeitungsform: "Dosentomaten" gehören zu "Konserven & Fertigprodukte", frische "Tomate" zu "Obst & Gemüse", "TK-Erbsen" zu "Tiefkühl"
${HERB_CATEGORY_RULE}
- "${DEFAULT_CATEGORY}" nur wenn wirklich keine andere Kategorie passt
- ${language === "de" ? "Deutsche" : "English"} Zutatennamen

Zutaten:
${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}

Antworte NUR mit einem JSON-Array (kein Markdown, keine Erklärung):
[{"name": "Tomate", "category": "Obst & Gemüse"}]`,
      },
    ],
  });

  const text = textFromHaikuResponse(response, "categorizeIngredients");
  const cleaned = stripMarkdownCodeBlock(text);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (e) {
    console.error("[categorizeIngredients] JSON parse failed", {
      stopReason: response.stop_reason,
      count: names.length,
      textLen: text.length,
      tail: text.slice(-200),
      err: e instanceof Error ? e.message : String(e),
    });
    return [];
  }

  if (!Array.isArray(parsed)) {
    console.error("[categorizeIngredients] response not an array", { stopReason: response.stop_reason });
    return [];
  }

  const categoryByKey = new Map(
    INGREDIENT_CATEGORIES.map((c) => [normalizeForMatch(c), c] as const)
  );
  const nameByKey = new Map(names.map((n) => [normalizeForMatch(n), n] as const));

  const result: CategorizedIngredient[] = [];
  const seen = new Set<string>();
  for (const item of parsed as Record<string, unknown>[]) {
    if (typeof item?.name !== "string" || typeof item.category !== "string") continue;
    const name = nameByKey.get(normalizeForMatch(item.name));
    const category = categoryByKey.get(normalizeForMatch(item.category));
    // Unknown name or category → skip, caller keeps what it has
    if (!name || !category || seen.has(name)) continue;
    seen.add(name);
    result.push({ name, category });
  }
  return result;
}

// Splits a flat ingredient list into components by asking Claude to group them.
// Returns null if the AI determines the recipe is single-component.
export async function classifyComponentsWithAI(
  title: string,
  ingredients: Array<{ name: string; amount?: number; unit?: string }>,
  instructions: string[]
): Promise<Array<{ name: string; ingredientIndices: number[] }> | null> {
  const ingredientLines = ingredients
    .map((i, idx) => {
      const amt = i.amount != null ? `${i.amount}` : "";
      const unit = i.unit ?? "";
      return `${idx + 1}. ${[amt, unit, i.name].filter(Boolean).join(" ")}`;
    })
    .join("\n");

  const instructionContext = instructions.length > 0
    ? `\nZubereitungs-Schritte (zur Kontext-Hilfe):\n${instructions.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
    : "";

  const text = await askClaude("classifyComponents", 4000, [
      {
        role: "user",
        content: `Du bekommst ein Rezept, dessen Zutaten alle in einer flachen Liste stehen. Vermutlich besteht das Rezept aber aus mehreren benannten Komponenten (z.B. "Hähnchen-Spieße + Quinoa-Taboulé + Minz-Raita").

Titel: ${title}

Zutaten:
${ingredientLines}${instructionContext}

Teile die Zutaten in 2-4 Komponenten auf. Achte auf den Titel — wenn dort "X mit Y" oder "X & Y" steht, sind das die Komponenten.

Antworte NUR mit JSON-Array (kein Markdown):
[{"name": "Hähnchen-Spieße", "ingredientIndices": [11, 12, 13]}, {"name": "Quinoa-Taboulé", "ingredientIndices": [1, 2, 3, 4, 5, 6, 7, 8]}]

- ingredientIndices sind 1-basiert wie oben
- Jede Zutat muss genau einer Komponente zugeordnet werden
- Komponenten-Namen kurz und präzise (max 4 Wörter)
- Falls keine sinnvolle Aufteilung möglich (Rezept ist wirklich nur eine Sache): []`,
      },
  ], SCHEMAS.classifyComponents);

  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripMarkdownCodeBlock(text));
  } catch (err) {
    console.error("[classifyComponentsWithAI] JSON parse failed", { error: String(err), length: text.length });
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length < 2) return null;

  const result: Array<{ name: string; ingredientIndices: number[] }> = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") return null;
    const obj = item as Record<string, unknown>;
    if (typeof obj.name !== "string" || !Array.isArray(obj.ingredientIndices)) return null;
    const indices = (obj.ingredientIndices as unknown[])
      .filter((n): n is number => typeof n === "number" && n >= 1 && n <= ingredients.length)
      .map((n) => n - 1);
    if (indices.length === 0) return null;
    result.push({ name: obj.name, ingredientIndices: indices });
  }

  // Sanity check: every ingredient should be assigned exactly once
  const assigned = new Set(result.flatMap((c) => c.ingredientIndices));
  if (assigned.size < ingredients.length * 0.8) return null; // 80% threshold, allow minor drops

  return result;
}

/**
 * Längster Seitentext, der an die Rezept-Extraktion geht. Liegt über den
 * 20.000 Zeichen, die `/api/recipes/import/text` annimmt (#382). Was darüber
 * hinausgeht, wird gekürzt und im Log vermerkt.
 */
export const EXTRACT_MAX_PAGE_CHARS = 40_000;

export async function extractRecipesWithAI(html: string, targetLanguage: string = "de"): Promise<ScrapedRecipeResult[]> {
  const fullText = stripHtml(html);
  if (fullText.length > EXTRACT_MAX_PAGE_CHARS) {
    console.warn(
      `[extractRecipesWithAI] Seitentext gekuerzt: ${fullText.length} Zeichen, Grenze ${EXTRACT_MAX_PAGE_CHARS}`
    );
  }
  const pageText = fullText.slice(0, EXTRACT_MAX_PAGE_CHARS);
  const langName = targetLanguage === "en" ? "English" : "Deutsch";

  const text = await askClaude("extractRecipes", 16000, [
      {
        role: "user",
        content: `Du siehst den Text einer Rezeptseite (aus einer Website oder einem PDF).
Extrahiere alle Rezepte so vollständig und exakt, dass jemand sie anhand deiner Ausgabe nachkochen kann.

Sprache: Gib alle Felder (title, description, ingredients, instructions, components) auf ${langName} aus. Wenn das Original in einer anderen Sprache ist, übersetze es. Eigennamen (z.B. "Pad Thai", "Tarte Tatin") bleiben unverändert.

Für das Feld "instructions" gilt:
- Lies die Schritte in der Reihenfolge wie sie im Text stehen (von oben nach unten).
- Die Reihenfolge muss logisch nachkochbar sein.
- Jeder Schritt ist eine vollständige, eigenständige Aktion.
- Füge keinen Schritt ein der nur durch einen Lesefehler doppelt erscheint — echte Wiederholungen die das Rezept vorsieht sind korrekt.
- Erfinde keine Schritte die im Text nicht vorhanden sind.

WICHTIG zu Mahlzeiten aus mehreren Komponenten:
Wenn das Rezept aus mehreren benannten Komponenten besteht (z.B. "Hähnchen-Spieße + Quinoa-Taboulé + Raita", oder Abschnitte wie "Für die Marinade", "Für die Sauce"), gib zusätzlich ein Feld "components" zurück mit je Komponente einem Eintrag {name, ingredients, instructions}.
- "ingredients" pro Komponente: nur die zur Komponente gehörenden Zutaten; "name" ist exakt derselbe Name wie im Top-Level "ingredients"
- "instructions" pro Komponente: die Schritte die zur Komponente gehören
- Der Top-Level "ingredients" enthält trotzdem alle Zutaten flach (für die Einkaufsliste)
- Der Top-Level "instructions" enthält trotzdem alle Schritte in Reihenfolge
- Nur wenn das Rezept aus 2+ klar abgegrenzten Komponenten besteht — sonst kein components-Feld

${SPRIG_RULE}

Antworte NUR mit einem JSON-Array (kein Markdown, keine Erklärung). Wenn keine Rezepte vorhanden: [].
Jedes Rezept:
{
  "title": "string",
  "description": "string (optional)",
  "servings": number (optional),
  "prepTime": number (Minuten, optional),
  "cookTime": number (Minuten, optional),
  "instructions": ["schritt 1", "schritt 2", ...],
  "ingredients": [{"name": "string", "amount": number (optional), "unit": "${UNITS_PIPE} (optional)"}],
  "components": [{"name": "string", "ingredients": [...], "instructions": [...]}] (optional, nur bei Mehr-Komponenten-Mahlzeiten)
}

Seitentext:
${pageText}`,
      },
  ]);

  if (text === null) {
    console.error("[extractRecipesWithAI] no answer from model (refusal or no text block)");
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripMarkdownCodeBlock(text));
  } catch (err) {
    console.error("[extractRecipesWithAI] JSON parse failed", { error: String(err), length: text.length });
    throw new Error("AI response was not readable JSON");
  }
  if (!Array.isArray(parsed)) return [];

  const recipes = parsed.map(toUsableRecipe).filter((r) => r !== null);
  if (recipes.length < parsed.length) {
    console.warn(
      `[extractRecipesWithAI] ${parsed.length - recipes.length} von ${parsed.length} Rezepten ohne Titel oder Zutatenliste verworfen`
    );
  }
  // Lieferte das Modell Einträge, aber keinen brauchbaren, ist das ein
  // Fehlschlag und nicht "kein Rezept auf der Seite".
  if (parsed.length > 0 && recipes.length === 0) {
    throw new Error("AI response contained no usable recipe");
  }
  return recipes;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Eine Zutat geht nie still verloren (#401): Ein Text wird zum Namen. Ohne
 * brauchbaren Namen bleibt sie mit leerem Namen stehen. Sie zählt in der
 * Vorschau mit, und das Speichern lehnt das Rezept sichtbar ab.
 */
function toIngredient(value: unknown): ScrapedRecipeResult["ingredients"][number] {
  if (typeof value === "string") return { name: value };
  const fields = isObject(value) ? value : {};
  return { ...fields, name: typeof fields.name === "string" ? fields.name : "" };
}

const toIngredients = (value: unknown) => (Array.isArray(value) ? value.map(toIngredient) : []);

/** Schritte als Texte; `{text}` wird zu seinem Text. `dropped` zählt, was sich nicht lesen lässt. */
function toSteps(value: unknown): { steps: string[]; dropped: number } {
  if (value === undefined || value === null) return { steps: [], dropped: 0 };
  const list = Array.isArray(value) ? value : [value];
  const steps = list
    .map((s) => (isObject(s) ? s.text : s))
    .filter((s): s is string => typeof s === "string");
  return { steps, dropped: list.length - steps.length };
}

/**
 * Ein Element der Extraktion prüfen (#401). `null`, wenn Titel oder
 * Zutatenliste fehlen. Komponenten ohne Namen und unlesbare Schritte fallen
 * weg und werden gezählt ins Log geschrieben, ohne Inhalt.
 */
function toUsableRecipe(value: unknown): ScrapedRecipeResult | null {
  if (!isObject(value)) return null;
  if (typeof value.title !== "string" || !value.title.trim() || !Array.isArray(value.ingredients)) return null;

  const { steps, dropped } = toSteps(value.instructions);
  let droppedSteps = dropped;
  const rawComponents = value.components ?? [];
  const list: unknown[] = Array.isArray(rawComponents) ? rawComponents : [rawComponents];
  const components = list
    .filter((c): c is Record<string, unknown> => isObject(c) && typeof c.name === "string" && c.name.trim() !== "")
    .map((c) => {
      const own = toSteps(c.instructions);
      droppedSteps += own.dropped;
      return { ...c, name: c.name as string, ingredients: toIngredients(c.ingredients), instructions: own.steps };
    });
  const droppedComponents = list.length - components.length;
  if (droppedSteps > 0 || droppedComponents > 0) {
    console.warn(
      `[extractRecipesWithAI] unlesbar und verworfen: ${droppedSteps} Schritte, ${droppedComponents} Komponenten`
    );
  }

  return {
    ...value,
    ingredients: toIngredients(value.ingredients),
    instructions: steps,
    components: components.length > 0 ? components : undefined,
  } as ScrapedRecipeResult;
}

/** Die Übersetzung hat kein brauchbares Ergebnis geliefert (#204). Das Original gilt als nicht übersetzt. */
export class TranslationFailedError extends Error {
  constructor(reason: string) {
    super(`Translation failed: ${reason}`);
    this.name = "TranslationFailedError";
  }
}

export async function translateRecipe(
  recipe: ScrapedRecipeResult,
  targetLanguage: string = "de"
): Promise<ScrapedRecipeResult> {
  const langName = targetLanguage === "en" ? "English" : "Deutsch";
  const text = await askClaude("translateRecipe", 16000, [
      {
        role: "user",
        content: `Übersetze dieses Rezept-JSON nach ${langName}. Eigennamen ("Pad Thai", "Tarte Tatin", Eigennamen von Gerichten/Marken/Personen) bleiben unverändert. Mengen, Einheiten, Zahlen unverändert. Struktur (Schlüssel-Namen, Reihenfolge, Anzahl der Einträge) identisch lassen. Zutatennamen, die mehrfach vorkommen (Liste und Komponenten), überall gleich übersetzen. Falls bereits in ${langName}: unverändert zurückgeben.

Antworte AUSSCHLIESSLICH mit dem JSON-Objekt — kein Vorwort, kein Markdown:

${JSON.stringify(recipe)}`,
      },
  ]);

  if (text === null) {
    console.error("[translateRecipe] no answer from model (refusal or no text block)");
    throw new TranslationFailedError("no answer from model");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripMarkdownCodeBlock(text));
    if (!isObject(parsed)) throw new Error("answer is not a recipe object");
  } catch (err) {
    console.error("[translateRecipe] JSON parse failed", { error: String(err), length: text.length });
    throw new TranslationFailedError("answer not readable");
  }
  // Die Vorschau ersetzt das Original: eine Übersetzung ohne Zutaten oder
  // Schritte, die es vorher gab, darf nicht als Erfolg gelten (#401).
  const translated = parsed as Record<string, unknown>;
  for (const key of ["ingredients", "instructions"] as const) {
    const before: unknown = recipe[key];
    const after = translated[key];
    if (Array.isArray(before) && before.length > 0 && !(Array.isArray(after) && after.length > 0)) {
      console.error(`[translateRecipe] ${key} missing in answer`);
      throw new TranslationFailedError(`${key} missing`);
    }
  }
  return parsed as ScrapedRecipeResult;
}

/**
 * Hauptzutaten eines Rezepts als Kernnamen für den Kochbuch-Index (#169).
 * `knownNames` sind die schon vergebenen Namen der Familie, damit dieselbe
 * Zutat nicht in jedem Rezept anders heißt. Fehler und leere Antworten ergeben
 * null: das Rezept bleibt dann "noch nicht eingeordnet".
 */
export async function identifyMainIngredients(
  title: string,
  ingredientNames: string[],
  knownNames: string[] = []
): Promise<string[] | null> {
  try {
    if (ingredientNames.length === 0) return null;
    const response = await client.messages.create({
      model: MODELS.identifyMainIngredients,
      max_tokens: 200,
      thinking: { type: "disabled" },
      messages: [
        {
          role: "user",
          content: `Du ordnest ein Rezept in das Zutaten-Register eines Kochbuchs ein. Nenne 1 bis ${MAIN_INGREDIENTS_MAX} Hauptzutaten: das, was das Gericht ausmacht und wonach man es im Register suchen würde.

Regeln:
- Nur der Kernname, ohne Menge, Zubereitung, Klammern oder Zusätze: "Auberginen (ca. 600 g)" → "Aubergine"
- Das Grundprodukt statt Teilstück oder Sorte: "Hähnchenbrust" → "Hähnchen", "Cherrytomaten" → "Tomate", "Tellerlinsen" → "Linsen"
- Singular, außer die Zutat wird üblicherweise im Plural genannt: "Tomate", "Kartoffel", aber "Linsen", "Kichererbsen", "Nudeln"
- Niemals Salz, Pfeffer oder Wasser
- Keine Würz- und Grundzutaten: Öl, Butter, Essig, Zucker, Mehl, Brühe, Wein, Gewürze, Kräuter, Chili, Zitrone, Limette, Zwiebel, Knoblauch. Das gilt auch, wenn sie im Titel stehen ("Kreuzkümmel-Fisch" → "Fisch"). Ausnahme nur, wenn es das Gericht ohne sie nicht gäbe (Zwiebelsuppe → "Zwiebel", Pesto → "Basilikum")
- Der Name des Gerichts ist keine Zutat: nicht "Flammkuchen", sondern was darauf liegt
- Die wichtigste Hauptzutat steht immer zuerst: die, ohne die das Gericht ein anderes wäre (Melanzane alla parmigiana → "Aubergine", "Tomate")
- Lieber wenige als viele, meist 1 oder 2. Eine dritte Zutat nur, wenn sie gleichrangig ist. Ein Gericht aus einer Hauptsache hat nur einen Eintrag
- In der Sprache der Zutatenliste antworten
${knownNames.length > 0 ? `- Diese Namen gibt es im Register schon. Verwende sie, wenn dieselbe Zutat gemeint ist: ${knownNames.join(", ")}\n` : ""}
Rezept: ${title}
Zutaten:
${ingredientNames.map((n) => `- ${n}`).join("\n")}

Antworte NUR mit einem JSON-Array aus Texten (kein Markdown, keine Erklärung), zum Beispiel: ["Aubergine", "Linsen"]`,
        },
      ],
    });
    const text = textFromHaikuResponse(response, "identifyMainIngredients");
    const names = parseMainIngredients(text);
    return names.length > 0 ? names : null;
  } catch (err) {
    console.error("[ai] identifyMainIngredients fehlgeschlagen:", err);
    return null;
  }
}

/**
 * Küche, Diät und Saison eines Rezepts für das Kochbuch (#157), ein Aufruf für
 * alle drei Urteile. `mainIngredients` sind die schon bestimmten Hauptzutaten:
 * Die Saison richtet sich nach ihnen. Die Antwort wird im Code geprüft
 * (`parseRecipeProfile`); Fehler, Verweigerung und unbrauchbare Antworten
 * ergeben null, das Rezept bleibt dann "noch nicht beurteilt".
 */
export async function profileRecipe(
  title: string,
  ingredientNames: string[],
  mainIngredients: string[] = [],
  tags: string[] = []
): Promise<RecipeProfile | null> {
  try {
    if (ingredientNames.length === 0) return null;
    const request = {
      model: MODELS.profileRecipe,
      max_tokens: 500,
      thinking: { type: "disabled" as const },
      messages: [
        {
          role: "user" as const,
          content: buildProfilePrompt(title, ingredientNames, mainIngredients, tags),
        },
      ],
    };
    // Ein zweiter Versuch, wenn die Antwort nicht lesbar war: Haiku liefert gelegentlich
    // Text ohne JSON. Eine Verweigerung wirft in textFromHaikuResponse und wird nicht wiederholt.
    let profile: RecipeProfile | null = null;
    for (let attempt = 1; attempt <= 2 && !profile; attempt++) {
      const response = await client.messages.create(request);
      const text = textFromHaikuResponse(response, "profileRecipe");
      profile = parseRecipeProfile(text);
      if (!profile) {
        // Nur der Titel, nie die Zutaten oder die Antwort im Wortlaut.
        console.warn(`[ai] profileRecipe: kein brauchbares Urteil für "${title.slice(0, 80)}" (Versuch ${attempt})`, {
          stopReason: response.stop_reason,
          textLen: text.length,
          hasJson: text.includes("{"),
        });
      }
    }
    return profile;
  } catch (err) {
    console.error("[ai] profileRecipe fehlgeschlagen:", err);
    return null;
  }
}

/**
 * Ordnet jedem Schritt die Zutaten zu, die dort gebraucht werden (#221), für die
 * Koch-Ansicht. `tabs` sind die Reiter der Koch-Ansicht (ein namenloser Reiter,
 * wenn das Rezept keine Komponenten mit eigenen Schritten hat). Die Antwort wird
 * gegen die echten Schritte und Zutaten geprüft (`parseStepAssignment`); Fehler,
 * Verweigerung und unbrauchbare Antworten ergeben null: das Rezept bleibt ohne
 * Zuordnung, die Ansicht nimmt den Namensvergleich.
 */
export async function assignStepIngredients(
  title: string,
  tabs: AssignTab[]
): Promise<Array<Array<number[] | null> | null> | null> {
  try {
    if (!tabs.some((t) => t.steps.length > 0 && t.ingredients.length > 0)) return null;
    const blocks = tabs
      .map((tab, t) => {
        const head = tab.name ? `Teil ${t + 1}: ${tab.name}` : `Teil ${t + 1}`;
        return `${head}
Zutaten:
${tab.ingredients.map((n, i) => `${i + 1}. ${n}`).join("\n")}
Schritte:
${tab.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`;
      })
      .join("\n\n");
    const response = await client.messages.create({
      model: MODELS.assignStepIngredients,
      max_tokens: 4000,
      thinking: { type: "disabled" },
      messages: [
        {
          role: "user",
          content: `Du bereitest ein Rezept für die Koch-Ansicht auf. Sie zeigt zu jedem Schritt die Zutaten, die man dafür bereitstellen muss. Ordne jedem Schritt die Zutaten aus der Zutatenliste desselben Teils zu, die in diesem Schritt gebraucht werden.

Regeln:
- Eine Zutat gehört zu einem Schritt, wenn sie dort verwendet wird, auch wenn sie anders benannt ist: "Kürbis" meint den Hokkaido, "das Gemüse" meint die Gemüsezutaten dieses Teils, "würzen" meint Salz und Pfeffer, "Brühe aufgießen" meint die Brühe
- Eine Zutat, die die Liste als eine Zeile führt ("Salz, Pfeffer"), ist eine Zutat: Wird eine der beiden gebraucht, gehört die Zeile dazu
- Eine Zutat kann in mehreren Schritten gebraucht werden, dann steht sie bei jedem davon
- Zu jedem Schritt nur die Zutaten nennen, die in diesem Schritt neu in die Hand genommen werden
- Eine Zubereitung, die in einem früheren Schritt entstanden ist (Paste, Sauce, Dressing, Marinade, Gewürzmischung, vorbereitetes Gemüse), zählt später nicht noch einmal mit ihren Einzelzutaten: "Makrele mit der Chermoula einreiben" nennt nur die Makrele, nicht die Zutaten der Chermoula
- Beim Anrichten und Servieren zählt nur, was erst jetzt dazukommt (zum Beispiel Brot oder Kräuter zum Bestreuen)
- Eine Zutat, die in Teilmengen an mehreren Stellen gebraucht wird ("2 TL Öl" hier, "restliches Öl" dort), steht bei jeder dieser Stellen, nicht nur beim ersten Mal
- Nur Zutaten, die der Schritt tatsächlich braucht. Ein Wort, das nur so beginnt wie eine Zutat, ist keine ("Salzkartoffeln" braucht kein Salz, "Eintopf" kein Ei), und eine bloße Nennung im Rückblick ("das Gemüse vom Anfang") braucht nichts Neues
- Schritte ohne Zutaten (abkühlen lassen, rühren, warten) bekommen eine leere Liste
- Nummern beziehen sich immer auf die Liste des jeweiligen Teils
- Jeden Schritt jedes Teils nennen, für jeden Schritt einen Eintrag, auch wenn er keine Zutat braucht (leere Liste). Das gilt ebenso, wenn die Schrittliste Zwischenüberschriften oder zwei Varianten hintereinander enthält

${title ? `Rezept: ${title}\n\n` : ""}${blocks}

Antworte NUR mit einem JSON-Array (kein Markdown, keine Erklärung), ein Eintrag je Teil, zum Beispiel:
[{"tab": 1, "steps": [{"step": 1, "ingredients": [2, 5]}, {"step": 2, "ingredients": []}]}]`,
        },
      ],
    });
    const text = textFromHaikuResponse(response, "assignStepIngredients");
    return parseStepAssignment(text, tabs);
  } catch (err) {
    console.error("[ai] assignStepIngredients fehlgeschlagen:", err);
    return null;
  }
}
