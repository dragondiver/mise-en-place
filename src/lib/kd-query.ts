/**
 * Worttrennung für die Suche am Küchen-Display (#281). Diktiert kommen ganze
 * Sätze ("Irgendwas mit Fisch"); nur die Wörter mit Inhalt sollen suchen.
 */

/** Füllwörter, die nie ein Rezept beschreiben. Kleingeschrieben. "ohne" fehlt mit Absicht: Verneinung kennt die Suche nicht. */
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

/** Wörter der Anfrage ohne Füllwörter und Doppelte, in der gesprochenen Reihenfolge, höchstens SEARCH_MAX_WORDS. */
export function splitSearchWords(query: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const raw of query.normalize("NFC").split(/[^\p{L}\p{N}-]+/u)) {
    const word = raw.replace(/^-+|-+$/g, "");
    const key = word.toLocaleLowerCase("de");
    if (Array.from(word).length < 2 || SEARCH_FILLER_WORDS.has(key) || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
  }
  return words.slice(0, SEARCH_MAX_WORDS);
}
