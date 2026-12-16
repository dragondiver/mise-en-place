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
 * Das erste vollständige JSON-Objekt im Text, nach Klammern gezählt (Strings
 * werden beachtet). Greedy bis zur letzten "}" träfe bei Text nach dem Objekt
 * ("... {Hinweis}") zu viel; Markdown-Zäune und Erklärungen drumherum stören nicht.
 */
export function firstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/**
 * Modellantwort lesen: das erste JSON-Objekt im Text, auch wenn Erklärungen
 * davor oder danach stehen. Jedes Feld wird einzeln geprüft; was nicht passt,
 * bleibt leer und steht im Log. Ohne ein einziges brauchbares Feld: null.
 */
export function parseRecipeProfile(text: string): RecipeProfile | null {
  const json = firstJsonObject(text);
  if (!json) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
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

/**
 * Monate als zusammenhängende Bereiche für die Anzeige: [4, 5, 6, 9] wird
 * [[4, 6], [9, 9]]. Der Jahreswechsel zählt als Naht (11, 12, 1 ist ein
 * Bereich [11, 1]), alle zwölf Monate sind ein Bereich [1, 12] (ganzjährig).
 */
export function monthRanges(seasonMonths: readonly number[]): [number, number][] {
  const months = cleanSeasonMonths([...seasonMonths]);
  if (months.length === 0) return [];
  if (months.length === 12) return [[1, 12]];
  const ranges: [number, number][] = [];
  for (const m of months) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === m - 1) last[1] = m;
    else ranges.push([m, m]);
  }
  // Dezember und Januar hängen zusammen.
  if (ranges.length > 1 && ranges[0][0] === 1 && ranges[ranges.length - 1][1] === 12) {
    const first = ranges.shift()!;
    ranges[ranges.length - 1][1] = first[1];
  }
  return ranges;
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
  "fleisch", "speck", "schinken", "wurst", "huhn", "hähnchen", "rind", "schwein", "lamm",
  "fisch", "lachs", "thunfisch", "garnele", "gelatine",
];
/**
 * "Hack" als Tierwort (Hackfleisch, Rinderhack, Hackbällchen), aber nicht das
 * Verb: "gehackt", "feingehackt", "grobgehackt", "Gehackte Tomaten", "hacken".
 */
const HACK_MEAT = /(?<!ge)hack(?!t|te|en\b)/;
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
    const animal = words.some((w) => lower.includes(w)) || HACK_MEAT.test(lower);
    // Ei nur als Wortanfang, sonst träfe es "Reis" und "Weizen".
    const egg = diet === "vegan" && /(^|[^a-zäöüß])(ei|eier|eigelb|eiweiß)([^a-zäöüß]|$)/.test(lower);
    if (animal || egg) hits.push(name);
  }
  return hits;
}

/**
 * Der Prompt für `profileRecipe`. Hier und nicht in `ai.ts`, damit ein Test ihn
 * ohne Anthropic-Client prüfen kann. Das Modell urteilt; die Regeln zur Diät
 * sagen ihm, wie es mit Alternativen und Tierprodukten umgeht (#157).
 * `tags` sind die Tags des Rezepts, ein Hinweis, kein Urteil.
 */
export function buildProfilePrompt(
  title: string,
  ingredientNames: readonly string[],
  mainIngredients: readonly string[] = [],
  tags: readonly string[] = []
): string {
  const tagLine = tags.length > 0 ? `Tags des Rezepts (Hinweis, kein Urteil): ${tags.join(", ")}\n` : "";
  return `Du ordnest ein Rezept für ein Kochbuch ein: Küche, Ernährungsform und Saison.

cuisine: genau eine dieser Küchen: ${CUISINES.join(", ")}.
- deutsch: Deutschland und Österreich (Wiener Schnitzel, Kaiserschmarrn, Tafelspitz zählen als deutsch), auch deutsche Hausmannskost
- orientalisch: Türkei, Libanon, Israel, Nordafrika, Iran
- asiatisch: China, Japan, Korea, Thailand, Vietnam
- Indisch ist eine eigene Küche, nicht asiatisch
- international, wenn das Gericht keiner Küche klar zuzuordnen ist

diet: genau einer von vegan, vegetarisch, fleisch.
- vegan: keine tierischen Produkte, auch kein Ei, keine Milchprodukte, kein Honig, keine Gelatine
- vegetarisch: kein Fleisch und kein Fisch, aber Ei, Milchprodukte, Honig, Butter oder Ghee
- fleisch: enthält Fleisch, Fisch, Meeresfrüchte, Speck, Wurst oder Fleischbrühe als feste Zutat
- Nennt eine Zutat eine pflanzliche Alternative ("Hühnerbrühe oder Gemüsebrühe", "Gemüsebrühe (oder Hühnerfond)", "Ghee oder Olivenöl", "Hühnerfond oder Wasser"), zählt die Alternative: Das Gericht geht auch ohne das Tierprodukt, es ist nicht "fleisch". Gemeint ist dann die vegetarische Fassung
- Butter, Ghee, Käse, Parmesan, Ei und Honig sind vegetarisch, kein Fleisch
- Fisch und Meeresfrüchte (auch Sardellen, Fischsauce) gelten hier als "fleisch", weil es keinen eigenen Wert für Fisch gibt
- Die Tags des Rezepts sind ein Hinweis: Steht dort "vegetarisch" oder "vegan" und die Zutaten widersprechen dem nicht eindeutig (also kein Fleisch und kein Fisch ohne Alternative), folge dem Tag. Widersprechen die Zutaten klar, gelten die Zutaten

seasonMonths: die Monate (Zahlen 1 bis 12), in denen das Gericht mit frischen Zutaten aus der Region Saison hat. Saison in Deutschland.
- Nur frische Hauptzutaten zählen. Tiefkühl- und Dosenware zählt nicht
- Ein Gericht aus Vorrat (Nudeln, Reis, Linsen, Kichererbsen, Kartoffeln aus dem Lager) ist ganzjährig: alle zwölf Monate
- Sind mehrere Hauptzutaten frisch, gelten die Monate, in denen alle Saison haben
- Spargel zum Beispiel: [4, 5, 6]

Rezept: ${title}
${tagLine}${mainIngredients.length > 0 ? `Hauptzutaten: ${mainIngredients.join(", ")}\n` : ""}Zutaten:
${ingredientNames.map((n) => `- ${n}`).join("\n")}

Antworte NUR mit einem JSON-Objekt (kein Markdown, keine Erklärung), zum Beispiel: {"cuisine": "italienisch", "diet": "vegetarisch", "seasonMonths": [6, 7, 8, 9]}`;
}
