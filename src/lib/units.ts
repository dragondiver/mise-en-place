/**
 * The units an ingredient or shopping item can have — the one list behind
 * the Prisma enum `Unit`, the validators, the AI prompts, the MCP tools and
 * the unit pickers. A new unit goes here, into `enum Unit` (with a
 * migration) and into `units` in messages/*.json.
 *
 * Client-safe: no server imports.
 */
export const UNITS = [
  "g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung", "handvoll",
  "zweig", "stiel",
] as const;

export type Unit = (typeof UNITS)[number];

export const isUnit = (u: string): u is Unit => (UNITS as readonly string[]).includes(u);

/** Sprigs and stems of herbs (#425). */
export const isSprigUnit = (u: string) => u === "zweig" || u === "stiel";

/** "g|kg|…" for the JSON schemas in AI prompts. */
export const UNITS_PIPE = UNITS.join("|");

/** Spellings from recipes, imports and other languages → unit. */
export const UNIT_ALIASES: Record<string, Unit> = {
  g: "g", gram: "g", gramm: "g",
  kg: "kg", kilogram: "kg", kilogramm: "kg",
  ml: "ml", milliliter: "ml",
  l: "l", liter: "l",
  stück: "stueck", stueck: "stueck", stk: "stueck", piece: "stueck", pieces: "stueck",
  el: "el", essl: "el", esslöffel: "el", tablespoon: "el", tablespoons: "el", tbsp: "el",
  tl: "tl", teelöffel: "tl", teaspoon: "tl", teaspoons: "tl", tsp: "tl",
  prise: "prise", pinch: "prise",
  bund: "bund", bunch: "bund",
  dose: "dose", can: "dose",
  packung: "packung", pack: "packung", package: "packung",
  handvoll: "handvoll", handful: "handvoll", handfuls: "handvoll",
  // Not "stalk" (celery stalks) and not "Stange" (cinnamon, leek).
  zweig: "zweig", zweige: "zweig", zweigen: "zweig", zweiglein: "zweig", sprig: "zweig", sprigs: "zweig",
  stiel: "stiel", stiele: "stiel", stielen: "stiel", stängel: "stiel", stängeln: "stiel", stengel: "stiel",
  stem: "stiel", stems: "stiel",
};

/** The unit for a spelling, or undefined when it is none of ours. */
export function toUnit(raw: string): Unit | undefined {
  const key = raw.toLowerCase().trim().replace(/\.$/, "");
  return UNIT_ALIASES[key] ?? (isUnit(key) ? key : undefined);
}

/**
 * Unit for arbitrary input: known spellings via `toUnit`, everything else
 * falls back to "stueck" (a list without a unit is worse than one with a
 * wrong unit) — but loudly, with a warning naming where it happened.
 */
export function toUnitOrFallback(raw: unknown, context: string): Unit {
  if (typeof raw === "string") {
    const unit = toUnit(raw);
    if (unit) return unit;
  }
  console.warn(`[${context}] unknown unit, falling back to "stueck"`, { unit: raw });
  return "stueck";
}
