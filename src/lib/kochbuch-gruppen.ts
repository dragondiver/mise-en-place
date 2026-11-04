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
  } catch {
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

/** Passt der Suchtext auf den Text? Ein Plural-n am Suchtext zählt nicht ("Auberginen" findet "Aubergine"). */
export function matchesIndexSearch(text: string, query: string): boolean {
  const q = searchKey(query);
  if (!q) return true;
  const hay = searchKey(text);
  return hay.includes(q) || hay.includes(q.replace(/n$/, ""));
}

type IndexEntryLike = { name: string; recipes: { id: string; title: string }[] };

/**
 * Suchfeld im Kochbuch: Passt der Name einer Hauptzutat, bleiben alle ihre
 * Rezepte stehen, sonst nur die Rezepte, deren Titel passt. Einträge ohne
 * Rezept fallen heraus.
 */
export function filterIndexEntries<T extends IndexEntryLike>(entries: T[], query: string): T[] {
  return entries
    .map((e) =>
      matchesIndexSearch(e.name, query)
        ? e
        : { ...e, recipes: e.recipes.filter((r) => matchesIndexSearch(r.title, query)) }
    )
    .filter((e) => e.recipes.length > 0);
}
