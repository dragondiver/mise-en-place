/**
 * Gruppierung des Kochbuch-Zutaten-Index (#167) und Prüfung der Hauptzutaten (#169). Eigene Datei ohne Prisma-Import,
 * damit die Client-Seite sie laden kann.
 */
import MiniSearch, { type Query } from "minisearch";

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

/** Füllwörter fallen aus dem Suchtext ("Lachs mit Reis" findet "Lachs auf Reis"). */
const FILLER_WORDS = new Set([
  "mit", "und", "oder", "auf", "aus", "bei", "nach", "von", "vom", "zum", "zur", "der", "die", "das", "dem", "den",
  "ein", "eine", "fur",
]);
/** Kürzere Wörter fallen aus dem Suchtext. */
const MIN_WORD_LENGTH = 3;
/** Kürzeste Teilstücke eines Wortes, in denen die Suche mitten im Wort trifft ("suppe" in "Hühnersuppe"). */
const MIN_PART_LENGTH = 3;

function splitWords(text: string): string[] {
  return searchKey(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Die Wörter, nach denen gesucht wird: ohne Füllwörter und ohne Wörter unter 3 Buchstaben. */
function queryWords(query: string): string[] {
  return [...new Set(splitWords(query).filter((w) => Array.from(w).length >= MIN_WORD_LENGTH && !FILLER_WORDS.has(w)))];
}

/** Tippfehler-Toleranz je Wort: unter 4 Buchstaben keine, bis 7 ein Fehler, darüber zwei. */
function maxTypos(term: string): number {
  const n = Array.from(term).length;
  return n < 4 ? 0 : n <= 7 ? 1 : 2;
}

type SearchDoc = { id: string; text: string; parts: string };

/** Index über Wörter (`text`) und deren Endstücke (`parts`), damit auch ein Wortende trifft. */
function buildSearchIndex(items: { id: string; text: string }[]): MiniSearch<SearchDoc> {
  const ms = new MiniSearch<SearchDoc>({
    fields: ["text", "parts"],
    idField: "id",
    processTerm: (t) => t,
    tokenize: (text, field) => {
      const words = splitWords(text);
      if (field !== "parts") return words;
      return words.flatMap((w) => {
        const chars = Array.from(w);
        const parts: string[] = [];
        for (let i = 1; i + MIN_PART_LENGTH <= chars.length; i++) parts.push(chars.slice(i).join(""));
        return parts;
      });
    },
    searchOptions: { prefix: true, boost: { text: 1, parts: 0.3 } },
  });
  ms.addAll(items.map((i) => ({ ...i, parts: i.text })));
  return ms;
}

/** Ein Plural-n am Wortende zählt nicht ("Auberginen" findet "Aubergine"). */
function withoutPluralN(word: string): string | null {
  return word.endsWith("n") && Array.from(word).length > MIN_WORD_LENGTH ? word.slice(0, -1) : null;
}

/** Suchbaum für ein Wort: Wortanfang (und Tippfehler) im Wort, sonst Wortmitte oder -ende. */
function wordQuery(word: string, typos: boolean): Query {
  const forms = [word, withoutPluralN(word)].filter((w): w is string => w !== null);
  return {
    combineWith: "OR",
    queries: [
      { combineWith: "OR", queries: forms, fields: ["text"], prefix: true, fuzzy: typos ? maxTypos : false },
      { combineWith: "OR", queries: forms, fields: ["parts"], prefix: true, fuzzy: false },
    ],
  };
}

/** Eine Suchform (alle Wörter müssen passen) über den Index, bester Wert je Dokument. */
function runForm(ms: MiniSearch<SearchDoc>, words: string[], typos: boolean, into: Map<string, number>): void {
  const queries: Query[] = words.map((w) => wordQuery(w, typos));
  for (const hit of ms.search({ combineWith: "AND", queries })) {
    if (hit.score > (into.get(hit.id) ?? 0)) into.set(hit.id, hit.score);
  }
}

/**
 * Sucht den Suchtext in den Texten und gibt die Treffer mit ihrer Güte zurück, `null` bei leerem Suchtext (kein Filter).
 * Alle Wörter müssen passen. Erst ohne, nur wenn dann nichts passt, mit Tippfehlern. Hauptzutaten-Synonyme
 * (`expandSearchTerms`) gelten für den ganzen Suchtext. Besteht der Suchtext nur aus Füllwörtern oder kurzen Wörtern
 * ("ei", "n"), trifft er nur ganze Wörter, damit er nicht alles findet.
 */
function searchTexts(items: { id: string; text: string }[], query: string): Map<string, number> | null {
  const terms = expandSearchTerms(query);
  if (terms.length === 0) return null;
  const scores = new Map<string, number>();
  if (items.length === 0) return scores;
  const ms = buildSearchIndex(items);
  const forms = terms.map(queryWords).filter((w) => w.length > 0);
  if (forms.length === 0) {
    const exact: Query[] = splitWords(query).map((w) => ({ queries: [w], fields: ["text"], prefix: false, fuzzy: false }));
    for (const hit of ms.search({ combineWith: "AND", queries: exact })) scores.set(hit.id, hit.score);
    return scores;
  }
  for (const typos of [false, true]) {
    for (const f of forms) runForm(ms, f, typos, scores);
    if (scores.size > 0) break;
  }
  return scores;
}

/** Passt der Suchtext auf den Text? Leerer Suchtext passt immer. */
export function matchesIndexSearch(text: string, query: string): boolean {
  const scores = searchTexts([{ id: "0", text }], query);
  return scores === null || scores.size > 0;
}

type IndexEntryLike = { name: string; recipes: { id: string; title: string }[] };

/** Einträge, deren Name zum Suchtext passt, mit Güte je Eintrag (Position in `entries`). `null`: leerer Suchtext. */
function scoreEntryNames<T extends IndexEntryLike>(entries: T[], query: string): Map<string, number> | null {
  return searchTexts(entries.map((e, i) => ({ id: String(i), text: e.name })), query);
}

/** Güte der Rezepttitel (je Rezept-ID einmal) zum Suchtext. `null`: leerer Suchtext. */
function scoreTitles(recipes: { id: string; title: string }[], query: string): Map<string, number> | null {
  const unique = new Map(recipes.map((r) => [r.id, { id: r.id, text: r.title }]));
  return searchTexts([...unique.values()], query);
}

/**
 * Suchfeld im Kochbuch. Der genaueste Treffer gewinnt, in dieser Reihenfolge:
 * Hauptzutat (auch über ein Synonym, erst ohne, dann mit Tippfehler), Rezepttitel.
 * Passt eine Hauptzutat, zeigt der Index nur ihren Eintrag mit allen Rezepten:
 * Wer "Huhn" sucht, will nicht auch die Einträge Champignon und Nudeln sehen (#172).
 */
export function filterIndexEntries<T extends IndexEntryLike>(entries: T[], query: string): T[] {
  const names = scoreEntryNames(entries, query);
  if (names === null) return entries;
  if (names.size > 0) return entries.filter((_, i) => names.has(String(i)));
  const titles = scoreTitles(entries.flatMap((e) => e.recipes), query);
  return filterIndexTitles(entries, (id) => titles?.has(id) ?? true);
}

function filterIndexTitles<T extends IndexEntryLike>(entries: T[], match: (id: string) => boolean): T[] {
  return entries
    .map((e) => ({ ...e, recipes: e.recipes.filter((r) => match(r.id)) }))
    .filter((e) => e.recipes.length > 0);
}

/** Filter des Kochbuchs (#156). Die Werte rechnet `getKochbuch`, hier steht nur der Name. */
export type KochbuchFilter =
  | "proteinRich"
  | "fiberRich"
  | "quick"
  | "notCookedRecently"
  | "vegetarian"
  | "vegan"
  | "inSeason";

type FilterableRecipe = { id: string; cuisine?: string | null } & Record<KochbuchFilter, boolean | null>;

/**
 * Was das Kochbuch zu Suchtext und Filtern zeigt (#159). Dieselbe Funktion für
 * die Seite und für `GET /api/agent/recipes`, damit Elektra, Telefon und
 * Küchen-Display dieselben Rezepte finden wie das Suchfeld.
 *
 * Filter wirken zusammen (UND). Nur "ja" zählt, "unbekannt" fällt heraus.
 * Dasselbe gilt für die Küche (`cuisine`, #157): Rezepte ohne Küchenurteil
 * erscheinen unter keiner Küche.
 * Danach sucht es im Index (Hauptzutat vor Titel, wie `filterIndexEntries`), Rezepte ohne Hauptzutaten
 * werden über den Titel gesucht. `recipeIds` sind alle sichtbaren Rezepte, jedes
 * einmal, in der Reihenfolge des Index, die nicht eingeordneten am Ende.
 * `relevance` gibt je Rezept die Güte des Treffers (größer ist besser); ohne
 * Suchtext ist sie leer.
 */
export function searchKochbuch<E extends IndexEntryLike, U extends { id: string; title: string }>(
  data: { recipes: FilterableRecipe[]; index: E[]; unassigned: U[] },
  query: string,
  filters: Iterable<KochbuchFilter>,
  cuisine: string | null = null
): { index: E[]; unassigned: U[]; recipeIds: string[]; relevance: Map<string, number> } {
  const active = [...filters];
  const matching = new Set(
    data.recipes
      .filter((r) => active.every((k) => r[k] === true) && (cuisine === null || r.cuisine === cuisine))
      .map((r) => r.id)
  );
  const filtered = data.index
    .map((e) => ({ ...e, recipes: e.recipes.filter((r) => matching.has(r.id)) }))
    .filter((e) => e.recipes.length > 0);
  const candidates = data.unassigned.filter((r) => matching.has(r.id));
  const relevance = new Map<string, number>();

  const names = scoreEntryNames(filtered, query);
  if (names === null) {
    const recipeIds = [...new Set([...filtered.flatMap((e) => e.recipes.map((r) => r.id)), ...candidates.map((r) => r.id)])];
    return { index: filtered, unassigned: candidates, recipeIds, relevance };
  }
  const titles = scoreTitles([...filtered.flatMap((e) => e.recipes), ...candidates], query) ?? new Map<string, number>();

  const index = names.size > 0 ? filtered.filter((_, i) => names.has(String(i))) : filterIndexTitles(filtered, (id) => titles.has(id));
  const unassigned = candidates.filter((r) => titles.has(r.id));

  filtered.forEach((e, i) => {
    const nameScore = names.get(String(i));
    if (nameScore === undefined) return;
    for (const r of e.recipes) relevance.set(r.id, Math.max(relevance.get(r.id) ?? 0, nameScore));
  });
  const recipeIds = [...new Set([...index.flatMap((e) => e.recipes.map((r) => r.id)), ...unassigned.map((r) => r.id)])];
  // Güte: Zutatentreffer plus Titeltreffer, damit unter den Rezepten einer Hauptzutat das mit dem passenden Titel vorn steht.
  for (const id of recipeIds) relevance.set(id, (relevance.get(id) ?? 0) + (titles.get(id) ?? 0));
  return { index, unassigned, recipeIds, relevance };
}
