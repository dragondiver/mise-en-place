/**
 * Worttrennung für die Suche am Küchen-Display (#281, #343). Diktiert kommen
 * ganze Sätze ("Irgendwas mit Fisch"); nur die Wörter mit Inhalt sollen suchen.
 * "ohne", "kein", "keine", "keinen" verneinen das folgende Inhaltswort
 * ("Kürbis ohne Sahne"): Es steht dann in `exclude` statt in `include`. Der
 * Ausschluss läuft über "und", "oder" und Kommas weiter ("ohne Sahne und Ei"),
 * "mit" beendet ihn ("keine Sahne mit Kürbis").
 */

/** Füllwörter, die nie ein Rezept beschreiben. Kleingeschrieben. Die Verneinungswörter stehen in NEGATION_WORDS und sind keine Suchwörter. */
export const SEARCH_FILLER_WORDS: ReadonlySet<string> = new Set([
  "irgendwas", "irgendwie", "irgendein", "irgendeine", "etwas", "was", "mit", "von", "aus", "im", "in", "am", "auf",
  "ein", "eine", "einen", "einem", "einer", "mal", "bitte", "für", "fuer", "und", "oder", "zum", "zur", "zu",
  "der", "die", "das", "den", "dem", "ich", "wir", "möchte", "moechte", "hätte", "haette", "will", "gern", "gerne",
  "such", "suche", "suchen", "zeig", "zeige", "zeigen", "mir", "uns", "rezept", "rezepte", "heute", "vielleicht",
  "doch", "noch", "auch", "kochen", "essen", "gibt", "es", "hast", "du", "hätten", "haetten",
  "gericht", "gerichte", "lecker", "leckeres", "leckere", "lust", "hunger", "haben", "habe", "hab", "kann", "könnte", "koennte",
]);

/** Mehr Wörter kosten mehr Abfragen und bringen nichts; der Rest wird ignoriert. */
export const SEARCH_MAX_WORDS = 5;

/** Höchstens so viele Ausschlusswörter; der Rest wird ignoriert. */
export const SEARCH_MAX_EXCLUDES = 5;

/** Wörter, nach denen der Ausschluss beginnt. Kleingeschrieben. */
export const NEGATION_WORDS: ReadonlySet<string> = new Set(["ohne", "kein", "keine", "keinen", "keinem", "keiner"]);

export type ParsedSearchQuery = {
  /** Wörter, die suchen, ohne Füllwörter und Doppelte, höchstens SEARCH_MAX_WORDS. */
  include: string[];
  /** Wörter, die Rezepte ausschließen, höchstens SEARCH_MAX_EXCLUDES. */
  exclude: string[];
};

/** Teilt die Anfrage in Suchwörter und Ausschlusswörter, in der gesprochenen Reihenfolge. */
export function parseSearchQuery(query: string): ParsedSearchQuery {
  const include: string[] = [];
  const exclude: string[] = [];
  const seenInclude = new Set<string>();
  const seenExclude = new Set<string>();
  let negating = false;
  for (const token of query.normalize("NFC").match(/[\p{L}\p{N}-]+|,/gu) ?? []) {
    if (token === ",") continue; // Komma beendet den Ausschluss nicht
    const word = token.replace(/^-+|-+$/g, "");
    const key = word.toLocaleLowerCase("de");
    if (NEGATION_WORDS.has(key)) {
      negating = true;
      continue;
    }
    if (key === "mit") {
      negating = false;
      continue;
    }
    if (Array.from(word).length < 2 || SEARCH_FILLER_WORDS.has(key)) continue;
    const [seen, list] = negating ? [seenExclude, exclude] : [seenInclude, include];
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(word);
  }
  const excluded = new Set(exclude.map((w) => w.toLocaleLowerCase("de")));
  return {
    include: include.filter((w) => !excluded.has(w.toLocaleLowerCase("de"))).slice(0, SEARCH_MAX_WORDS),
    exclude: exclude.slice(0, SEARCH_MAX_EXCLUDES),
  };
}

/** Die Suchwörter der Anfrage ohne Füllwörter und ohne Ausschlüsse (`parseSearchQuery(query).include`). */
export function splitSearchWords(query: string): string[] {
  return parseSearchQuery(query).include;
}
