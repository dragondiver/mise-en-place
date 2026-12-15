/**
 * Gespeicherte Zuordnung "Schritt -> Zutaten" für die Koch-Ansicht
 * (mise-en-place#221). Reine Logik, kein React, keine Datenbank, kein Modell.
 *
 * Das Modell urteilt, dieser Code prüft und rechnet: Was das Modell liefert,
 * wird gegen die echten Schritte und Zutaten des Rezepts gehalten, alles
 * andere fliegt raus. Gespeichert wird je Reiter der Koch-Ansicht
 * (`buildCookView`), mit einem Fingerabdruck über Schritte und Zutaten des
 * Reiters. Passt der Fingerabdruck nicht mehr, gilt die Zuordnung als
 * veraltet und wird nicht benutzt; dann entscheidet der Namensvergleich.
 */
import type { CookTab, CookView } from "./cook-view";

/** Ein Reiter, wie ihn das Modell sieht: nur Texte, keine Mengen. */
export type AssignTab = { name: string; steps: string[]; ingredients: string[] };

/** Je Schritt die Indizes der Zutaten des Reiters; null = nicht zugeordnet (Namensvergleich). */
export type StoredTab = { hash: string; steps: Array<number[] | null> };

/** Ein Eintrag je Reiter in der Reihenfolge von `buildCookView`; null = für diesen Reiter nichts. */
export type StoredStepIngredients = { version: 1; tabs: Array<StoredTab | null> };

export function assignTabOf(tab: Pick<CookTab, "name" | "steps" | "ingredients">): AssignTab {
  return { name: tab.name, steps: tab.steps, ingredients: tab.ingredients.map((i) => i.name) };
}

/** cyrb53: kleiner, schneller Hash ohne Abhängigkeit, im Browser und in Node gleich. */
function cyrb53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Fingerabdruck über Schritte und Zutatennamen eines Reiters, in Reihenfolge. */
export function tabFingerprint(tab: Pick<AssignTab, "steps" | "ingredients">): string {
  return cyrb53(JSON.stringify([tab.steps, tab.ingredients]));
}

function stripFence(text: string): string {
  return text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
}

/** Nur ganze Zahlen von 1 bis max; doppelte raus; aufsteigend; ergibt 0-basierte Indizes. */
function validIndices(raw: unknown, max: number): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  for (const n of raw) {
    if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max) seen.add(n - 1);
  }
  return [...seen].sort((a, b) => a - b);
}

/**
 * Prüft die Antwort des Modells und macht daraus die Zuordnung je Reiter und
 * Schritt. Erwartet wird (alles 1-basiert, wie im Prompt):
 *   [{ "tab": 1, "steps": [{ "step": 1, "ingredients": [2, 5] }] }]
 * Unbekannte Reiter, Schritte und Zutaten werden verworfen, ebenso Einträge
 * der falschen Form. Ein Schritt, den die Antwort nicht (gültig) nennt, bleibt
 * null und fällt auf den Namensvergleich zurück. Gibt null zurück, wenn die
 * Antwort kein JSON ist oder gar nichts Brauchbares enthält.
 */
export function parseStepAssignment(text: string, tabs: AssignTab[]): Array<Array<number[] | null> | null> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFence(text));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;

  const result: Array<Array<number[] | null> | null> = tabs.map(() => null);
  let usable = false;
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const { tab, steps } = entry as { tab?: unknown; steps?: unknown };
    if (typeof tab !== "number" || !Number.isInteger(tab) || tab < 1 || tab > tabs.length) continue;
    if (!Array.isArray(steps)) continue;
    const target = tabs[tab - 1];
    const perStep = result[tab - 1] ?? target.steps.map(() => null as number[] | null);
    for (const s of steps) {
      if (!s || typeof s !== "object") continue;
      const { step, ingredients } = s as { step?: unknown; ingredients?: unknown };
      if (typeof step !== "number" || !Number.isInteger(step) || step < 1 || step > target.steps.length) continue;
      if (!Array.isArray(ingredients)) continue;
      perStep[step - 1] = validIndices(ingredients, target.ingredients.length);
      usable = true;
    }
    result[tab - 1] = perStep;
  }
  return usable ? result : null;
}

/**
 * Zuordnung samt Fingerabdrücken, bereit zum Speichern. Ein Reiter, bei dem es
 * etwas zuzuordnen gibt, das Modell aber keinem Schritt etwas zugeordnet hat,
 * wird mit Fingerabdruck und lauter null gespeichert ("berechnet, nichts
 * gefunden"): `hasCurrentAssignment` erkennt ihn dann als aktuell und das nächste
 * Speichern ruft das Modell nicht noch einmal auf (mise-en-place#258). Die
 * Ansicht fällt für solche Schritte weiter auf den Namensvergleich zurück.
 * Reiter ohne Schritte oder ohne Zutaten bleiben null. null, wenn es nirgends
 * etwas zu speichern gibt.
 */
export function buildStoredStepIngredients(
  tabs: AssignTab[],
  assigned: Array<Array<number[] | null> | null>
): StoredStepIngredients | null {
  const out = tabs.map((tab, i): StoredTab | null => {
    if (tab.steps.length === 0 || tab.ingredients.length === 0) return null;
    const steps = assigned[i] ?? tab.steps.map(() => null as number[] | null);
    return { hash: tabFingerprint(tab), steps };
  });
  if (out.every((t) => t === null)) return null;
  return { version: 1, tabs: out };
}

function isStoredTab(value: unknown): value is StoredTab {
  if (!value || typeof value !== "object") return false;
  const { hash, steps } = value as { hash?: unknown; steps?: unknown };
  return (
    typeof hash === "string" &&
    Array.isArray(steps) &&
    steps.every((s) => s === null || (Array.isArray(s) && s.every((n) => Number.isInteger(n))))
  );
}

/**
 * Die gespeicherte Zuordnung eines Reiters, wenn sie zum heutigen Stand von
 * Schritten und Zutaten passt; sonst null (veraltet, kaputt, nie berechnet).
 * `raw` ist das Json-Feld des Rezepts, wie es aus der Datenbank oder der API kommt.
 */
export function storedStepsForTab(
  raw: unknown,
  tabIndex: number,
  tab: Pick<CookTab, "name" | "steps" | "ingredients">
): Array<number[] | null> | null {
  if (!raw || typeof raw !== "object") return null;
  const { version, tabs } = raw as { version?: unknown; tabs?: unknown };
  if (version !== 1 || !Array.isArray(tabs)) return null;
  const entry = tabs[tabIndex];
  if (!isStoredTab(entry)) return null;
  const current = assignTabOf(tab);
  if (entry.steps.length !== current.steps.length) return null;
  if (entry.hash !== tabFingerprint(current)) return null;
  return entry.steps;
}

/**
 * Hat jeder Reiter, bei dem es etwas zuzuordnen gibt (Schritte und Zutaten), eine
 * passende Zuordnung? Gilt auch als wahr, wenn es nirgends etwas zuzuordnen gibt.
 * Das Nachlauf-Skript und der Speicherweg rechnen dann nicht.
 */
export function hasCurrentAssignment(raw: unknown, view: CookView): boolean {
  const todo = view.tabs
    .map((tab, i) => ({ tab, i }))
    .filter(({ tab }) => tab.steps.length > 0 && tab.ingredients.length > 0);
  return todo.every(({ tab, i }) => storedStepsForTab(raw, i, tab) !== null);
}

/** Gibt es in keinem Reiter etwas zuzuordnen (keine Schritte oder keine Zutaten)? */
export function nothingToAssign(view: CookView): boolean {
  return !view.tabs.some((tab) => tab.steps.length > 0 && tab.ingredients.length > 0);
}
