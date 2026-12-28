// "8 Thymianzweige" -> 8 zweig "Thymian" (#425). Only the herbs listed here are
// split; any other name stays as it is ("Selleriestiele", "Zimtstangen").
//
// Client-safe: no server imports.

import { isSprigUnit, toUnit, type Unit } from "./units";

/** Herb -> the spellings it takes in front of "-zweig"/"-stiel" (linking letters). */
const HERBS: Record<string, string[]> = {
  Basilikum: ["basilikum"],
  Bohnenkraut: ["bohnenkraut"],
  Dill: ["dill"],
  Estragon: ["estragon"],
  Kerbel: ["kerbel"],
  Koriander: ["koriander"],
  Lavendel: ["lavendel"],
  Liebstöckel: ["liebstöckel"],
  Majoran: ["majoran"],
  Melisse: ["melisse", "melissen"],
  Minze: ["minz", "minze", "minzen"],
  Oregano: ["oregano"],
  Petersilie: ["petersilie", "petersilien"],
  Rosmarin: ["rosmarin"],
  Salbei: ["salbei"],
  Thymian: ["thymian"],
  Zitronenmelisse: ["zitronenmelisse", "zitronenmelissen"],
  Zitronenthymian: ["zitronenthymian"],
};

const BY_PREFIX = new Map(
  Object.entries(HERBS).flatMap(([herb, prefixes]) => prefixes.map((p) => [p, herb] as const))
);
// Longest first, so that "minzen" is tried before "minz".
const PREFIX = [...BY_PREFIX.keys()].sort((a, b) => b.length - a.length).join("|");
const PART = "zweiglein|zweigen|zweige|zweig|stielen|stiele|stiel|stängeln|stängel|stengel";

// "Thymianzweige" and "Rosmarin (Zweige)", both only at the start of the name
// and followed by its end, a comma or a bracket.
const COMPOUND = new RegExp(`^(${PREFIX})(${PART})(?=$|\\s|,|\\()`, "i");
const BRACKET = new RegExp(`^(${PREFIX})\\s*\\(\\s*(${PART})\\s*\\)`, "i");
// "Rosmarinzweige und Thymian" is two things; splitting it would guess.
const SECOND_ITEM = /^\s*(?:(?:und|oder|bzw\.?|sowie)(?!\p{L})|[&+/])/iu;

// Nor is "Rosmarinzweige, Thymian" split: the comma starts a second herb here,
// not a note like ", gehackt".
const SECOND_HERB = new RegExp(`^\\s*,\\s*(?:${PREFIX})(?:${PART})?(?!\\p{L})`, "iu");

/** Name and unit of a listed herb given as sprigs or stems, else undefined. */
export function splitHerbCompound(name: string): { name: string; unit: Unit } | undefined {
  const match = COMPOUND.exec(name) ?? BRACKET.exec(name);
  if (!match) return undefined;
  const rest = name.slice(match[0].length);
  if (SECOND_ITEM.test(rest) || SECOND_HERB.test(rest)) return undefined;
  const herb = BY_PREFIX.get(match[1].toLowerCase());
  const unit = toUnit(match[2]);
  if (!herb || !unit || !isSprigUnit(unit)) return undefined;
  return { name: `${herb}${rest}`, unit };
}
