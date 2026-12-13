/**
 * Gruppierung des Kochbuch-Zutaten-Index (#167) und Prüfung der Hauptzutaten (#169). Eigene Datei ohne Prisma-Import,
 * damit die Client-Seite sie laden kann.
 */
export const INDEX_COLLATOR = new Intl.Collator("de", { sensitivity: "base" });
/** Gruppe für alles, was nicht mit einem Buchstaben beginnt (Ziffer, Strich, Bruch). */
export const INDEX_OTHER_KEY = "#";

/**
 * Gruppenschlüssel einer Zutat: erster Buchstabe, groß und ohne Diakritika
 * (Ä → A, Ö → O, Ü → U). Beginnt der Name nicht mit einem Buchstaben, ist
 * der Schlüssel "#".
 */
export function ingredientGroupKey(name: string): string {
  const stripped = name.trim().normalize("NFD").replace(/\p{M}/gu, "");
  const first = Array.from(stripped)[0];
  if (!first || !/^\p{L}$/u.test(first)) return INDEX_OTHER_KEY;
  return first.toLocaleUpperCase("de")[0];
}

/** Erst nach Gruppenschlüssel ("#" zuletzt), dann nach Collator: Sortierung und Gruppierung teilen denselben Schlüssel. */
export function compareIndexEntries(a: { name: string }, b: { name: string }): number {
  const ka = ingredientGroupKey(a.name);
  const kb = ingredientGroupKey(b.name);
  if (ka !== kb) {
    if (ka === INDEX_OTHER_KEY) return 1;
    if (kb === INDEX_OTHER_KEY) return -1;
    return INDEX_COLLATOR.compare(ka, kb);
  }
  return INDEX_COLLATOR.compare(a.name, b.name);
}

/** Gruppiert Index-Einträge nach Gruppenschlüssel; jeder Schlüssel kommt genau einmal vor, "#" am Ende. */
export function groupIngredientIndex<T extends { name: string }>(
  entries: T[]
): { letter: string; entries: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const e of [...entries].sort(compareIndexEntries)) {
    const key = ingredientGroupKey(e.name);
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }
  return [...groups].map(([letter, list]) => ({ letter, entries: list }));
}

/** Höchstens so viele Hauptzutaten pro Rezept. */
export const MAIN_INGREDIENTS_MAX = 3;
/** Grundzutaten, die nie im Index stehen, auch wenn das Modell sie nennt (kleingeschrieben). */
const NEVER_MAIN = new Set(["salz", "meersalz", "pfeffer", "salz und pfeffer", "salz & pfeffer", "wasser"]);

/** Modellantwort lesen: das erste JSON-Array im Text, auch wenn davor oder danach Erklärungen stehen. */
export function parseMainIngredients(text: string): string[] {
  const match = text.match(/\[[^\]]*\]/);
  if (!match) return [];
  try {
    return cleanMainIngredients(JSON.parse(match[0]));
  } catch (err) {
    console.error("[parseMainIngredients] JSON parse failed", { error: String(err), length: text.length });
    return [];
  }
}

/**
 * Antwort des Modells prüfen: nur nichtleere Texte, keine Grundzutaten, jede
 * Zutat einmal, höchstens `MAIN_INGREDIENTS_MAX`. Das Modell urteilt, der Code
 * sorgt dafür, dass das Urteil die Form hält.
 */
export function cleanMainIngredients(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    const key = name.toLocaleLowerCase("de");
    if (!name || NEVER_MAIN.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result.slice(0, MAIN_INGREDIENTS_MAX);
}

/** Vergleichsschlüssel einer Hauptzutat: Schreibung und Plural-n zählen nicht ("Kichererbse" = "kichererbsen"). */
export function mainIngredientKey(name: string): string {
  return name.trim().toLocaleLowerCase("de").replace(/n$/, "");
}

/** Für die Suche im Index: klein und ohne Diakritika, damit "Hahnchen" auch "Hähnchen" findet. */
function searchKey(text: string): string {
  return text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("de");
}

/** Andere Namen für eine Hauptzutat (#172), Schlüssel in der Form von `searchKey`. Nur dort pflegen. */
const SEARCH_SYNONYMS: Record<string, string[]> = {
  huhn: ["Hähnchen"],
  huhner: ["Hähnchen"],
  huhnchen: ["Hähnchen"],
  pasta: ["Nudeln"],
  pulpo: ["Oktopus"],
  melanzane: ["Aubergine"],
  // Oberbegriff: "Fisch" sucht auch die gängigen Sorten (#281). Garnelen & Co. sind kein Fisch.
  fisch: ["Lachs", "Kabeljau", "Thunfisch", "Forelle", "Seelachs", "Dorsch", "Zander", "Makrele", "Hering", "Scholle"],
};

/** Suchbegriff plus, falls bekannt, die Namen, unter denen die Zutat im Index steht. */
export function expandSearchTerms(query: string): string[] {
  const q = query.trim();
  if (!q) return [];
  return [q, ...(SEARCH_SYNONYMS[searchKey(q)] ?? [])];
}

/** Ab dieser Ähnlichkeit gilt ein Wort als Tippfehler-Treffer, dieselbe Schwelle wie in der Server-Suche. */
const TYPO_MIN_SIMILARITY = 0.45;
const TYPO_MIN_LENGTH = 4;

/** Trigramme wie bei pg_trgm: vorn zwei, hinten ein Leerzeichen. */
function trigrams(word: string): Set<string> {
  const chars = Array.from(`  ${word} `);
  const result = new Set<string>();
  for (let i = 0; i + 2 < chars.length; i++) result.add(chars.slice(i, i + 3).join(""));
  return result;
}

function wordSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  const shared = [...ta].filter((t) => tb.has(t)).length;
  return shared / (ta.size + tb.size - shared);
}

/** Wörtlicher Treffer: Teilwort, ohne Diakritika, ein Plural-n am Suchtext zählt nicht ("Auberginen" findet "Aubergine"). */
function matchesExact(text: string, term: string): boolean {
  const q = searchKey(term);
  const hay = searchKey(text);
  return hay.includes(q) || hay.includes(q.replace(/n$/, ""));
}

/** Tippfehler-Treffer: Der Suchbegriff ähnelt einem ganzen Wort des Textes ("Auberine" findet "Aubergine"). */
function matchesTypo(text: string, term: string): boolean {
  const q = searchKey(term);
  if (Array.from(q).length < TYPO_MIN_LENGTH) return false;
  return searchKey(text)
    .split(/[^\p{L}\p{N}]+/u)
    .some((word) => word && wordSimilarity(q, word) >= TYPO_MIN_SIMILARITY);
}

/** Passt der Suchtext auf den Text, wörtlich, über ein Synonym oder mit Tippfehler? Leerer Suchtext passt immer. */
export function matchesIndexSearch(text: string, query: string): boolean {
  const terms = expandSearchTerms(query);
  if (terms.length === 0) return true;
  return terms.some((t) => matchesExact(text, t) || matchesTypo(text, t));
}

/**
 * Wortweise Suche für Suchtexte aus mehreren Wörtern ("Caesar-Salat" findet "Caesar Salad", #314).
 * Der Suchtext wird an Leerzeichen und Bindestrichen getrennt, jedes Wort muss ein Wort des
 * Titels treffen, wörtlich oder mit Tippfehler. Ein einzelnes Wort bleibt Sache der Gesamtsuche.
 */
export function matchesIndexSearchWordwise(text: string, query: string): boolean {
  const words = searchKey(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length < 2) return false;
  const titleWords = searchKey(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.every((w) =>
    titleWords.some(
      (tw) =>
        tw.includes(w) ||
        tw.includes(w.replace(/n$/, "")) ||
        (Array.from(w).length >= TYPO_MIN_LENGTH && wordSimilarity(w, tw) >= TYPO_MIN_SIMILARITY)
    )
  );
}

type IndexEntryLike = { name: string; recipes: { id: string; title: string }[] };

/**
 * Suchfeld im Kochbuch. Der genaueste Treffer gewinnt, in dieser Reihenfolge:
 * Hauptzutat wörtlich oder über ein Synonym, Hauptzutat mit Tippfehler, Rezepttitel.
 * Passt eine Hauptzutat, zeigt der Index nur ihren Eintrag mit allen Rezepten:
 * Wer "Huhn" sucht, will nicht auch die Einträge Champignon und Nudeln sehen (#172).
 */
export function filterIndexEntries<T extends IndexEntryLike>(entries: T[], query: string): T[] {
  const whole = filterIndexWhole(entries, query);
  if (whole.length > 0) return whole;
  return filterIndexTitles(entries, (title) => matchesIndexSearchWordwise(title, query));
}

function filterIndexTitles<T extends IndexEntryLike>(entries: T[], match: (title: string) => boolean): T[] {
  return entries
    .map((e) => ({ ...e, recipes: e.recipes.filter((r) => match(r.title)) }))
    .filter((e) => e.recipes.length > 0);
}

/** Die Suche mit dem ganzen Suchtext: Hauptzutat wörtlich, Hauptzutat Tippfehler, Titel. */
function filterIndexWhole<T extends IndexEntryLike>(entries: T[], query: string): T[] {
  const terms = expandSearchTerms(query);
  if (terms.length === 0) return entries;
  const exact = entries.filter((e) => terms.some((t) => matchesExact(e.name, t)));
  if (exact.length > 0) return exact;
  const typo = entries.filter((e) => terms.some((t) => matchesTypo(e.name, t)));
  if (typo.length > 0) return typo;
  return filterIndexTitles(entries, (title) => matchesIndexSearch(title, query));
}

/** Filter des Kochbuchs (#156). Die Werte rechnet `getKochbuch`, hier steht nur der Name. */
export type KochbuchFilter = "proteinRich" | "fiberRich" | "quick" | "notCookedRecently";

type FilterableRecipe = { id: string } & Record<KochbuchFilter, boolean | null>;

/**
 * Was das Kochbuch zu Suchtext und Filtern zeigt (#159). Dieselbe Funktion für
 * die Seite und für `GET /api/agent/recipes`, damit Elektra, Telefon und
 * Küchen-Display dieselben Rezepte finden wie das Suchfeld.
 *
 * Filter wirken zusammen (UND). Nur "ja" zählt, "unbekannt" fällt heraus.
 * Danach sucht `filterIndexEntries` im Index, Rezepte ohne Hauptzutaten werden
 * über den Titel gesucht. `recipeIds` sind alle sichtbaren Rezepte, jedes einmal,
 * in der Reihenfolge des Index, die nicht eingeordneten am Ende.
 */
export function searchKochbuch<E extends IndexEntryLike, U extends { id: string; title: string }>(
  data: { recipes: FilterableRecipe[]; index: E[]; unassigned: U[] },
  query: string,
  filters: Iterable<KochbuchFilter>
): { index: E[]; unassigned: U[]; recipeIds: string[] } {
  const active = [...filters];
  const matching = new Set(data.recipes.filter((r) => active.every((k) => r[k] === true)).map((r) => r.id));
  const filtered = data.index
    .map((e) => ({ ...e, recipes: e.recipes.filter((r) => matching.has(r.id)) }))
    .filter((e) => e.recipes.length > 0);
  const candidates = data.unassigned.filter((r) => matching.has(r.id));
  let index = filterIndexWhole(filtered, query);
  let unassigned = candidates.filter((r) => matchesIndexSearch(r.title, query));
  if (index.length === 0 && unassigned.length === 0) {
    // Erst wenn die Gesamtsuche nirgends etwas findet, wortweise über die Titel (#314).
    index = filterIndexTitles(filtered, (title) => matchesIndexSearchWordwise(title, query));
    unassigned = candidates.filter((r) => matchesIndexSearchWordwise(r.title, query));
  }
  const recipeIds = [...new Set([...index.flatMap((e) => e.recipes.map((r) => r.id)), ...unassigned.map((r) => r.id)])];
  return { index, unassigned, recipeIds };
}
