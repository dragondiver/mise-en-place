/**
 * Küche, Diät und Saison eines Rezepts (#157).
 *
 * Das Modell urteilt einmal je Rezept (`profileRecipe` in `ai.ts`), der Code
 * prüft die Antwort und rechnet mit ihr. Die Küchenliste steht hier als
 * Konstante und nicht als Prisma-Enum: Eine Änderung braucht dann keine
 * Migration. Jede Antwort außerhalb der Liste verwirft der Code, das Feld
 * bleibt leer ("noch nicht beurteilt", nie "nein").
 */
import type { Tri } from "@/lib/protein-rich";

/** Reihenfolge wie in der Auswahl im Kochbuch. "international" ist der Rest ohne klare Zuordnung. */
export const CUISINES = [
  "deutsch",
  "italienisch",
  "französisch",
  "spanisch",
  "griechisch",
  "orientalisch",
  "indisch",
  "asiatisch",
  "mexikanisch",
  "amerikanisch",
  "international",
] as const;
export type Cuisine = (typeof CUISINES)[number];

/** Gleich dem Prisma-Enum `Diet`. `fleisch` heißt: enthält Fleisch oder Fisch. */
export const DIETS = ["vegan", "vegetarisch", "fleisch"] as const;
export type Diet = (typeof DIETS)[number];

export type RecipeProfile = {
  cuisine: Cuisine | null;
  diet: Diet | null;
  seasonMonths: number[];
};

/** Eine Küche aus der Modellantwort: nur ein Wert der Liste, Groß-/Kleinschreibung egal. */
export function cleanCuisine(raw: unknown): Cuisine | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLocaleLowerCase("de");
  return CUISINES.find((c) => c === key) ?? null;
}

export function cleanDiet(raw: unknown): Diet | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLocaleLowerCase("de");
  return DIETS.find((d) => d === key) ?? null;
}

/** Nur ganze Zahlen 1 bis 12, ohne Doppelte, aufsteigend. Alles andere fällt weg. */
export function cleanSeasonMonths(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const months = new Set<number>();
  for (const m of raw) {
    if (typeof m === "number" && Number.isInteger(m) && m >= 1 && m <= 12) months.add(m);
  }
  return [...months].sort((a, b) => a - b);
}

/**
 * Modellantwort lesen: das erste JSON-Objekt im Text, auch wenn Erklärungen
 * davor oder danach stehen. Jedes Feld wird einzeln geprüft; was nicht passt,
 * bleibt leer und steht im Log. Ohne ein einziges brauchbares Feld: null.
 */
export function parseRecipeProfile(text: string): RecipeProfile | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(match[0]);
  } catch (err) {
    console.error("[parseRecipeProfile] JSON parse failed", { error: String(err), length: text.length });
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const profile: RecipeProfile = {
    cuisine: cleanCuisine(obj.cuisine),
    diet: cleanDiet(obj.diet),
    seasonMonths: cleanSeasonMonths(obj.seasonMonths),
  };
  if (obj.cuisine != null && profile.cuisine === null) {
    console.warn("[parseRecipeProfile] Küche außerhalb der Liste verworfen", { cuisine: String(obj.cuisine).slice(0, 40) });
  }
  if (obj.diet != null && profile.diet === null) {
    console.warn("[parseRecipeProfile] Diät außerhalb der Liste verworfen", { diet: String(obj.diet).slice(0, 40) });
  }
  if (profile.cuisine === null && profile.diet === null && profile.seasonMonths.length === 0) return null;
  return profile;
}

/** Monat (1 bis 12) nach Berliner Zeit. Das Kochbuch gilt für Menschen in Berlin, nicht für UTC. */
export function berlinMonth(now: Date = new Date()): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", month: "numeric" })
    .formatToParts(now)
    .find((p) => p.type === "month");
  return Number(part?.value);
}

/** Saison jetzt? Ohne Urteil (leere Liste): unbekannt. Zwölf Monate sind ganzjährig und damit immer ja. */
export function inSeason(seasonMonths: readonly number[], now: Date = new Date()): Tri {
  if (seasonMonths.length === 0) return null;
  return seasonMonths.includes(berlinMonth(now));
}

/** "Vegetarisch" zeigt auch die veganen Rezepte. Ohne Urteil: unbekannt. */
export function isVegetarian(diet: Diet | null): Tri {
  if (diet === null) return null;
  return diet === "vegetarisch" || diet === "vegan";
}

export function isVegan(diet: Diet | null): Tri {
  if (diet === null) return null;
  return diet === "vegan";
}

const ANIMAL_WORDS = [
  "fleisch", "hack", "speck", "schinken", "wurst", "huhn", "hähnchen", "rind", "schwein", "lamm",
  "fisch", "lachs", "thunfisch", "garnele", "gelatine",
];
const NON_VEGAN_WORDS = ["milch", "sahne", "butter", "käse", "joghurt", "quark", "honig"];
/** Pflanzliche Zutaten, die ein Tierwort im Namen tragen. Sie lösen keinen Hinweis aus. */
const PLANT_BASED = [
  "kokosmilch", "hafermilch", "sojamilch", "mandelmilch", "reismilch", "nussmilch", "pflanzenmilch",
  "hafersahne", "sojasahne", "kokossahne", "pflanzensahne", "kokosjoghurt", "sojajoghurt",
  "erdnussbutter", "mandelbutter", "nussbutter", "kakaobutter", "sheabutter", "fleischtomate",
];

/**
 * Hinweise für den Probelauf des Nachlaufs: Das Modell sagt "vegetarisch"
 * oder "vegan", und ein Zutatenname enthält ein Tierwort. Eine Anregung zum
 * Nachsehen, keine Korrektur: Der Code ändert das Urteil nie. Gibt die
 * auslösenden Zutatennamen zurück.
 */
export function dietHints(diet: Diet | null, ingredientNames: readonly string[]): string[] {
  if (diet !== "vegetarisch" && diet !== "vegan") return [];
  const words = diet === "vegan" ? [...ANIMAL_WORDS, ...NON_VEGAN_WORDS] : ANIMAL_WORDS;
  const hits: string[] = [];
  for (const name of ingredientNames) {
    let lower = name.toLocaleLowerCase("de");
    for (const ok of PLANT_BASED) lower = lower.split(ok).join(" ");
    const animal = words.some((w) => lower.includes(w));
    // Ei nur als Wortanfang, sonst träfe es "Reis" und "Weizen".
    const egg = diet === "vegan" && /(^|[^a-zäöüß])(ei|eier|eigelb|eiweiß)([^a-zäöüß]|$)/.test(lower);
    if (animal || egg) hits.push(name);
  }
  return hits;
}
