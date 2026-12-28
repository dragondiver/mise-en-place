import { describe, it, expect, vi } from "vitest";
import {
  ClaudeError,
  KD_CLAUDE_SENTENCE_MAX,
  Proposal,
  claudeHref,
  cleanSentence,
  fetchProposal,
  proposalToCreateBody,
  proposalToOverviewInput,
  saveProposal,
} from "@/lib/kd-claude";
import { buildOverviewParts, stepSummary } from "@/lib/kd-overview";
import type { GeneratedRecipe } from "@/lib/ai";

const recipe: GeneratedRecipe = {
  title: "Lachs-Brokkoli-Pasta",
  description: "Aus dem Airfryer.",
  servings: 2,
  prepTime: 10,
  cookTime: 15,
  instructions: ["Brokkoli garen.", "Lachs dazulegen.", "Pasta kochen."],
  ingredients: [
    { name: "Lachsfilet", amount: 300, unit: "g", category: "Fleisch & Fisch" },
    { name: "Brokkoli", amount: 1, unit: "stueck", category: "Obst & Gemüse" },
  ],
  tags: ["airfryer"],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Ein Versprechen, das der Test von außen erfüllt. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("cleanSentence und claudeHref", () => {
  it("glättet Leerraum und kappt auf die Höchstlänge", () => {
    expect(cleanSentence("  Airfryer-Rezept \n für   Lachs ")).toBe("Airfryer-Rezept für Lachs");
    expect(cleanSentence("a".repeat(KD_CLAUDE_SENTENCE_MAX + 50))).toHaveLength(KD_CLAUDE_SENTENCE_MAX);
  });
  it("nimmt bei mehreren Parametern den ersten; Fehlendes ist leer", () => {
    expect(cleanSentence(["Kürbis", "x"])).toBe("Kürbis");
    expect(cleanSentence(undefined)).toBe("");
    expect(cleanSentence(null)).toBe("");
  });
  it("baut den Link mit kodiertem Satz; ohne Satz gibt es keinen", () => {
    expect(claudeHref("de", "Lachs & Brokkoli")).toBe("/de/kd/recipes/neu?satz=Lachs%20%26%20Brokkoli");
    expect(claudeHref("de", "   ")).toBeNull();
  });
});

describe("Vorschlag in Übersicht und Speicher-Body", () => {
  it("die Übersicht rechnet die Mengen auf andere Portionen um", () => {
    const input = proposalToOverviewInput(recipe);
    const parts = buildOverviewParts(input, 4, "de", "Weitere Zutaten");
    expect(parts).toHaveLength(1);
    expect(parts[0].ingredients.map((i) => [i.name, i.amount, i.unit])).toEqual([
      ["Lachsfilet", "600", "g"],
      ["Brokkoli", "2", "stueck"],
    ]);
    expect(stepSummary(input, "de")).toEqual({ steps: 3, parts: 1 });
  });
  it("der Body kennzeichnet das Rezept als KI-Rezept und nimmt nur Felder des Schemas", () => {
    const body = proposalToCreateBody(recipe, "de");
    expect(body.source).toBe("ai_generated");
    expect(body.language).toBe("de");
    expect(body.title).toBe("Lachs-Brokkoli-Pasta");
    expect(Object.keys(body)).not.toContain("hasPhoto");
    expect(body.ingredients).toEqual(recipe.ingredients);
  });
});

describe("fetchProposal", () => {
  it("schickt den Satz als preferences an /api/ai/generate", async () => {
    const f = vi.fn().mockResolvedValue(json(recipe));
    expect(await fetchProposal("  Lachs mit Brokkoli ", f)).toEqual(recipe);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/ai/generate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ preferences: "Lachs mit Brokkoli" });
  });
  it("meldet 429 als rate_limited, andere Fehler und Unbrauchbares als failed", async () => {
    await expect(fetchProposal("x", vi.fn().mockResolvedValue(json({ error: "rate_limited" }, 429)))).rejects.toMatchObject({ kind: "rate_limited" });
    await expect(fetchProposal("x", vi.fn().mockResolvedValue(json({}, 500)))).rejects.toMatchObject({ kind: "failed" });
    await expect(fetchProposal("x", vi.fn().mockResolvedValue(json({ title: "ohne Zutaten" })))).rejects.toMatchObject({ kind: "failed" });
    await expect(fetchProposal("x", vi.fn().mockRejectedValue(new Error("offline")))).rejects.toBeInstanceOf(ClaudeError);
  });
});

describe("saveProposal", () => {
  it("schickt den Body an /api/recipes und gibt die ID zurück", async () => {
    const f = vi.fn().mockResolvedValue(json({ id: "neu1" }, 201));
    expect(await saveProposal(recipe, "en", f)).toBe("neu1");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/recipes");
    expect(JSON.parse(init.body)).toMatchObject({ source: "ai_generated", language: "en", title: recipe.title });
  });
  it("wirft, wenn der Server ablehnt", async () => {
    await expect(saveProposal(recipe, "de", vi.fn().mockResolvedValue(json({}, 400)))).rejects.toThrow();
  });
});

describe("Proposal: gespeichert wird erst bei Behalten oder Los", () => {
  function make() {
    const gen = deferred<GeneratedRecipe>();
    const generate = vi.fn(() => gen.promise);
    const save = vi.fn().mockResolvedValue("id-1");
    return { gen, generate, save, p: new Proposal({ generate, save }) };
  }

  it("Warten und Ansehen speichern nichts", async () => {
    const { gen, save, p } = make();
    p.start();
    expect(p.state.phase).toBe("waiting");
    gen.resolve(recipe);
    await tick();
    expect(p.state).toMatchObject({ phase: "ready", recipe });
    expect(save).not.toHaveBeenCalled();
  });

  it("start ruft Claude nur einmal, auch bei doppeltem Effekt", () => {
    const { generate, p } = make();
    p.start();
    p.start();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("Behalten speichert genau einmal; ein zweites Behalten oder Los gibt dieselbe ID", async () => {
    const { gen, save, p } = make();
    p.start();
    gen.resolve(recipe);
    await tick();
    const [a, b] = await Promise.all([p.keep(), p.keep()]); // gleichzeitig getippt
    expect([a, b]).toEqual(["id-1", "id-1"]);
    expect(await p.keep()).toBe("id-1");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(recipe);
    expect(p.state).toMatchObject({ phase: "saved", id: "id-1" });
  });

  it("Zurück verwirft: nichts gespeichert, Behalten danach speichert nicht", async () => {
    const { gen, save, p } = make();
    p.start();
    gen.resolve(recipe);
    await tick();
    p.discard();
    expect(p.state.phase).toBe("discarded");
    expect(await p.keep()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("Zurück während Claude noch schreibt: die späte Antwort wird nicht angenommen", async () => {
    const { gen, save, p } = make();
    p.start();
    p.discard();
    gen.resolve(recipe);
    await tick();
    expect(p.state.phase).toBe("discarded");
    expect(await p.keep()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("Behalten vor der Antwort speichert nichts", async () => {
    const { save, p } = make();
    p.start();
    expect(await p.keep()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("Zurück nach dem Speichern lässt das gespeicherte Rezept stehen", async () => {
    const { gen, p } = make();
    p.start();
    gen.resolve(recipe);
    await tick();
    await p.keep();
    p.discard();
    expect(p.state.phase).toBe("saved");
  });

  it("scheitert das Speichern, bleibt der Vorschlag da und ein zweiter Versuch speichert", async () => {
    const gen = deferred<GeneratedRecipe>();
    const save = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("id-2");
    const p = new Proposal({ generate: () => gen.promise, save });
    p.start();
    gen.resolve(recipe);
    await tick();
    expect(await p.keep()).toBeNull();
    expect(p.state).toMatchObject({ phase: "ready", saveFailed: true });
    expect(await p.keep()).toBe("id-2");
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("Fehler von Claude: failed mit Art des Fehlers, nichts gespeichert", async () => {
    const save = vi.fn();
    const p = new Proposal({ generate: () => Promise.reject(new ClaudeError("rate_limited")), save });
    p.start();
    await tick();
    expect(p.state).toEqual({ phase: "failed", error: "rate_limited" });
    expect(await p.keep()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("meldet Änderungen an Zuhörer", async () => {
    const { gen, p } = make();
    const seen: string[] = [];
    p.subscribe(() => seen.push(p.state.phase));
    p.start();
    gen.resolve(recipe);
    await tick();
    await p.keep();
    expect(seen).toEqual(["ready", "saved"]);
  });
});
