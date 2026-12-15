/**
 * Neues Rezept mit Claude am Küchen-Display (#239). Reine Logik ohne React:
 * der Satz aus dem Suchfeld, der Weg vom Modellvorschlag zur Übersicht und
 * die Regel, dass ein Vorschlag erst bei "Behalten" oder "Los" gespeichert wird.
 *
 * Claude schreibt über `POST /api/ai/generate` (generateRecipe, mit Rate-Limit),
 * gespeichert wird über `POST /api/recipes`. Beides ist schon da; hier steht nur,
 * wann welcher Aufruf passiert.
 */
import type { GeneratedRecipe } from "@/lib/ai";
import type { OverviewRecipeInput } from "@/lib/kd-overview";

/** So lang darf der gesprochene Satz sein; länger wird abgeschnitten (ein Satz, kein Aufsatz). */
export const KD_CLAUDE_SENTENCE_MAX = 200;

/** Satz aus Suchfeld oder Query-Parameter: Leerraum geglättet, begrenzt; alles andere ist leer. */
export function cleanSentence(raw: string | string[] | null | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, KD_CLAUDE_SENTENCE_MAX).trim();
}

/** Ziel der Zeile "Neues Rezept mit Claude". Leer, wenn es keinen Satz gibt. */
export function claudeHref(locale: string, sentence: string): string | null {
  const s = cleanSentence(sentence);
  return s ? `/${locale}/kd/recipes/neu?satz=${encodeURIComponent(s)}` : null;
}

/** Der Vorschlag in der Form, die die Übersicht (buildOverviewParts, stepSummary) erwartet. */
export function proposalToOverviewInput(g: GeneratedRecipe): OverviewRecipeInput {
  return {
    servings: g.servings,
    instructions: g.instructions,
    components: null,
    ingredients: g.ingredients.map((i) => ({ amount: String(i.amount), unit: i.unit, ingredient: { name: i.name } })),
  };
}

/** Body für `POST /api/recipes`: der Vorschlag, als KI-Rezept gekennzeichnet. */
export function proposalToCreateBody(g: GeneratedRecipe, language: "de" | "en"): Record<string, unknown> {
  return {
    title: g.title,
    description: g.description,
    servings: g.servings,
    prepTime: g.prepTime,
    cookTime: g.cookTime,
    instructions: g.instructions,
    tags: g.tags,
    ingredients: g.ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit, category: i.category })),
    source: "ai_generated",
    language,
  };
}

export type ClaudeErrorKind = "rate_limited" | "failed";

export class ClaudeError extends Error {
  constructor(readonly kind: ClaudeErrorKind) {
    super(kind);
  }
}

/** Fragt Claude über die vorhandene Route. Der Satz geht als `preferences` ein. */
export async function fetchProposal(sentence: string, fetchFn: typeof fetch = fetch): Promise<GeneratedRecipe> {
  let res: Response;
  try {
    res = await fetchFn("/api/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferences: cleanSentence(sentence) }),
    });
  } catch {
    throw new ClaudeError("failed");
  }
  if (res.status === 429) throw new ClaudeError("rate_limited");
  if (!res.ok) throw new ClaudeError("failed");
  const data = (await res.json().catch(() => null)) as GeneratedRecipe | null;
  if (!data || typeof data.title !== "string" || !Array.isArray(data.ingredients) || !Array.isArray(data.instructions)) {
    throw new ClaudeError("failed");
  }
  return data;
}

/** Legt den Vorschlag im Kochbuch an und gibt die neue Rezept-ID zurück. */
export async function saveProposal(g: GeneratedRecipe, language: "de" | "en", fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn("/api/recipes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(proposalToCreateBody(g, language)),
  });
  if (!res.ok) throw new Error("save");
  const data = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (!data || typeof data.id !== "string") throw new Error("save");
  return data.id;
}

export type ProposalState =
  | { phase: "waiting" }
  | { phase: "ready"; recipe: GeneratedRecipe; saveFailed: boolean }
  | { phase: "saved"; recipe: GeneratedRecipe; id: string }
  | { phase: "failed"; error: ClaudeErrorKind }
  | { phase: "discarded" };

/**
 * Lebenslauf eines Vorschlags. Gespeichert wird genau dann, wenn `keep()` läuft
 * ("Behalten" oder "Los"), höchstens einmal. `discard()` ("Zurück") verwirft:
 * eine Antwort, die danach noch eintrifft, wird nicht mehr angenommen, und
 * `keep()` speichert nichts mehr. Wer die Seite einfach verlässt, hat nie
 * `keep()` aufgerufen, also liegt auch nichts im Kochbuch.
 */
export class Proposal {
  private current: ProposalState = { phase: "waiting" };
  private listeners = new Set<() => void>();
  private started = false;
  private saving: Promise<string | null> | null = null;

  constructor(
    private readonly deps: {
      generate: () => Promise<GeneratedRecipe>;
      save: (recipe: GeneratedRecipe) => Promise<string>;
    }
  ) {}

  get state(): ProposalState {
    return this.current;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(next: ProposalState) {
    this.current = next;
    this.listeners.forEach((fn) => fn());
  }

  /** Startet die Anfrage an Claude, einmal; weitere Aufrufe tun nichts (React ruft Effekte im Entwicklungsmodus doppelt auf). */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.deps.generate().then(
      (recipe) => {
        if (this.current.phase === "waiting") this.set({ phase: "ready", recipe, saveFailed: false });
      },
      (err) => {
        if (this.current.phase === "waiting") this.set({ phase: "failed", error: err instanceof ClaudeError ? err.kind : "failed" });
      }
    );
  }

  /** "Behalten" und "Los": speichert den Vorschlag einmal und gibt die ID zurück; null, wenn es nichts zu speichern gibt oder das Speichern scheitert. */
  keep(): Promise<string | null> {
    const s = this.current;
    if (s.phase === "saved") return Promise.resolve(s.id);
    if (s.phase !== "ready") return Promise.resolve(null);
    if (this.saving) return this.saving;
    const recipe = s.recipe;
    this.saving = this.deps.save(recipe).then(
      (id) => {
        this.saving = null;
        if (this.current.phase !== "ready") return null; // zwischendurch verworfen
        this.set({ phase: "saved", recipe, id });
        return id;
      },
      () => {
        this.saving = null;
        if (this.current.phase === "ready") this.set({ phase: "ready", recipe, saveFailed: true });
        return null;
      }
    );
    return this.saving;
  }

  /** "Zurück": der Vorschlag ist weg. Ein bereits gespeicherter bleibt gespeichert. */
  discard(): void {
    if (this.current.phase === "saved") return;
    this.set({ phase: "discarded" });
  }
}
