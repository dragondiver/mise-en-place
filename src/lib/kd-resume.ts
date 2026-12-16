/**
 * "Weiterkochen" am Küchen-Display: Das Display merkt sich im Browser, welches
 * Rezept mit wie vielen Portionen gekocht wird und wo (Reiter, Schritt je
 * Reiter). Reine Logik, kein React und kein Zugriff auf localStorage; die
 * Lese- und Schreibfunktionen am Ende nehmen den Speicher als Argument.
 */
import { berlinDateString } from "@/lib/kd-today";
import { KD_SERVINGS_MIN, parseServingsParam } from "@/lib/kd-servings";

export const KD_RESUME_KEY = "kd-weiterkochen";

export type KdResume = {
  recipeId: string;
  title: string;
  servings: number;
  /** Gewählter Reiter (0-basiert). */
  tab: number;
  /** Schritt je Reiter (0-basiert); fehlende Einträge gelten als 0. */
  steps: number[];
  /** Name des gewählten Teils für die Anzeige; leer bei Rezepten ohne Komponenten. */
  part: string;
  /** Zahl der Schritte im gewählten Teil, für "Schritt N von M". */
  total: number;
  /** Berliner Kalendertag, an dem der Stand zuletzt geschrieben wurde. */
  date: string;
};

function isNonNegInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 10_000;
}

/** Liest den gespeicherten Text; alles Unbrauchbare ergibt null. */
export function parseResume(raw: string | null | undefined): KdResume | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.recipeId !== "string" || !r.recipeId) return null;
  if (typeof r.title !== "string") return null;
  if (typeof r.servings !== "number" || !Number.isInteger(r.servings) || r.servings < 1 || r.servings > 100) return null;
  if (!isNonNegInt(r.tab)) return null;
  if (!Array.isArray(r.steps) || r.steps.length > 50 || !r.steps.every(isNonNegInt)) return null;
  if (typeof r.part !== "string" || !isNonNegInt(r.total)) return null;
  if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  return {
    recipeId: r.recipeId,
    title: r.title,
    servings: r.servings,
    tab: r.tab,
    steps: r.steps as number[],
    part: r.part,
    total: r.total,
    date: r.date,
  };
}

/** Stammt der Stand von einem früheren Berliner Kalendertag? */
export function isStale(resume: KdResume, now: Date = new Date()): boolean {
  return resume.date !== berlinDateString(now);
}

/** Der gemerkte Stand, wenn er gültig und von heute ist; sonst null. */
export function freshResume(raw: string | null | undefined, now: Date = new Date()): KdResume | null {
  const r = parseResume(raw);
  return r && !isStale(r, now) ? r : null;
}

/**
 * Begrenzt Reiter und Schritte auf das, was das Rezept heute hat.
 * `stepCounts` sind die Schritte je Reiter. Hat das Rezept keinen Reiter,
 * bleibt nichts zu merken (null).
 */
export function clampToRecipe(resume: KdResume, stepCounts: number[]): { tab: number; steps: number[] } | null {
  if (stepCounts.length === 0) return null;
  const tab = Math.min(resume.tab, stepCounts.length - 1);
  const steps = stepCounts.map((n, i) => Math.min(resume.steps[i] ?? 0, Math.max(0, n - 1)));
  return { tab, steps };
}

/**
 * Portionen beim Öffnen der Koch-Ansicht: die Adresse (?servings, 1 bis 100), wenn
 * sie eine gültige Zahl nennt; sonst die gemerkten Portionen desselben Rezepts;
 * sonst die des Rezepts.
 */
export function startServings(
  param: string | null | undefined,
  resume: KdResume | null,
  recipeId: string,
  recipeServings: number
): number {
  const fromUrl = parseServingsParam(param);
  if (fromUrl != null) return fromUrl;
  if (resume && resume.recipeId === recipeId) return resume.servings;
  return recipeServings;
}

/**
 * Stand beim Öffnen: gehört der gemerkte Stand zu diesem Rezept, geht es dort
 * weiter (begrenzt auf die heutigen Schrittzahlen), sonst von vorn.
 */
export function startState(
  resume: KdResume | null,
  recipeId: string,
  stepCounts: number[]
): { tab: number; steps: number[] } {
  const fresh = { tab: 0, steps: [] as number[] };
  if (!resume || resume.recipeId !== recipeId) return fresh;
  return clampToRecipe(resume, stepCounts) ?? fresh;
}

export function buildResume(input: {
  recipeId: string;
  title: string;
  servings: number;
  tab: number;
  steps: number[];
  part: string;
  total: number;
  now?: Date;
}): KdResume {
  return {
    recipeId: input.recipeId,
    title: input.title,
    servings: Math.max(KD_SERVINGS_MIN, Math.round(input.servings)),
    tab: input.tab,
    steps: input.steps,
    part: input.part,
    total: input.total,
    date: berlinDateString(input.now ?? new Date()),
  };
}

/** Der Speicher, den die Funktionen unten brauchen (localStorage passt). */
export type KdStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStore(): KdStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Liest den frischen Stand; ohne Speicher oder bei Fehlern null. */
export function loadResume(store: KdStore | null = browserStore(), now: Date = new Date()): KdResume | null {
  try {
    return store ? freshResume(store.getItem(KD_RESUME_KEY), now) : null;
  } catch {
    return null;
  }
}

/** Schreibt den Stand; ein Fehler (privater Modus, voll) bleibt folgenlos. */
export function saveResume(resume: KdResume, store: KdStore | null = browserStore()): void {
  try {
    store?.setItem(KD_RESUME_KEY, JSON.stringify(resume));
  } catch {
    // Das Display funktioniert auch ohne Merken.
  }
}

/** Vergisst den Stand, wenn er zu diesem Rezept gehört (z. B. weil es das Rezept nicht mehr gibt). */
export function clearResume(recipeId: string, store: KdStore | null = browserStore()): void {
  try {
    if (!store) return;
    const raw = store.getItem(KD_RESUME_KEY);
    if (raw && parseResume(raw)?.recipeId === recipeId) store.removeItem(KD_RESUME_KEY);
  } catch {
    // Folgenlos.
  }
}

/** Beendet das Weiterkochen: der gemerkte Stand fällt weg, egal zu welchem Rezept er gehört. */
export function discardResume(store: KdStore | null = browserStore()): void {
  try {
    store?.removeItem(KD_RESUME_KEY);
  } catch {
    // Folgenlos.
  }
}
