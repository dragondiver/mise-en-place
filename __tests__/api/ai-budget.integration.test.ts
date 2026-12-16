/**
 * KI-Budget fuer die Hintergrund-Aufrufe (issue #114): ein Zaehler pro
 * Familie in RateLimitLog. Ueber dem Budget entfaellt nur der KI-Schritt,
 * gespeichert wird trotzdem — und /api/agent/recipes antwortet wie vorher.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

// Wie in nutrition-recalc: after() sofort ausfuehren, damit die
// Hintergrundarbeit (Naehrwerte) im Test beobachtbar ist.
const offeneHintergrundarbeit = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      offeneHintergrundarbeit.push(Promise.resolve(fn()));
    },
  };
});

vi.mock("@/lib/ai", () => ({
  estimateNutrition: vi.fn(),
  classifyComponentsWithAI: vi.fn(),
  identifyMainIngredients: vi.fn(),
  profileRecipe: vi.fn(),
  assignStepIngredients: vi.fn(),
}));

vi.mock("@/lib/agent-auth", () => ({ requireAgentAuth: vi.fn() }));

import { estimateNutrition, classifyComponentsWithAI, identifyMainIngredients, profileRecipe, assignStepIngredients } from "@/lib/ai";
import { requireAgentAuth } from "@/lib/agent-auth";
import { allowAiEnrichment, AI_ENRICHMENT_MAX } from "@/lib/ai-budget";
import { createRecipe } from "@/lib/recipes";
import { POST as agentCreateRecipe } from "@/app/api/agent/recipes/route";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;

const budgetKey = () => ({ userId: `family:${ctx.familyId}`, action: "ai_enrichment" });

const REZEPT = {
  title: "Budget-Testrezept",
  servings: 2,
  instructions: ["Schneiden", "Braten"],
  tags: ["test"],
  ingredients: [
    { name: "Testaubergine", category: "Gemüse", amount: 600, unit: "g" as const },
    { name: "Testchili", category: "Gemüse", amount: 1, unit: "stueck" as const },
  ],
  source: "ai_generated" as const,
  language: "de" as const,
};

// Titel und Zutatenzahl, bei denen createRecipe die Komponenten per KI raet.
const MEHRTEILIG = {
  ...REZEPT,
  title: "Schnitzel mit Kartoffelsalat und Gurke",
  ingredients: Array.from({ length: 6 }, (_, i) => ({
    name: `Budgetzutat${i}`,
    category: "Sonstiges",
    amount: 1,
    unit: "stueck" as const,
  })),
};

async function hintergrundAbwarten() {
  while (offeneHintergrundarbeit.length > 0) {
    await Promise.all(offeneHintergrundarbeit.splice(0));
  }
}

async function budgetAusschoepfen() {
  await prisma.rateLimitLog.createMany({
    data: Array.from({ length: AI_ENRICHMENT_MAX }, () => budgetKey()),
  });
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

beforeEach(async () => {
  vi.mocked(estimateNutrition).mockReset().mockResolvedValue(null);
  vi.mocked(classifyComponentsWithAI).mockReset().mockResolvedValue(null);
  vi.mocked(identifyMainIngredients).mockReset().mockResolvedValue(null);
  vi.mocked(profileRecipe).mockReset().mockResolvedValue(null);
  vi.mocked(assignStepIngredients).mockReset().mockResolvedValue(null);
  vi.mocked(requireAgentAuth).mockResolvedValue({ userId: ctx.user.id, familyId: ctx.familyId });
  await prisma.rateLimitLog.deleteMany({ where: budgetKey() });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: budgetKey() });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("allowAiEnrichment", () => {
  it("laesst das Budget zu und lehnt den naechsten Aufruf ab", async () => {
    await prisma.rateLimitLog.createMany({
      data: Array.from({ length: AI_ENRICHMENT_MAX - 1 }, () => budgetKey()),
    });
    expect(await allowAiEnrichment(ctx.familyId, "test")).toBe(true);
    expect(await allowAiEnrichment(ctx.familyId, "test")).toBe(false);
    expect(await prisma.rateLimitLog.count({ where: budgetKey() })).toBe(AI_ENRICHMENT_MAX);
  });
});

describe("Rezept anlegen", () => {
  const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });

  it("zaehlt Naehrwert-Schaetzung, Hauptzutaten, Profil und Schritt-Zutaten gegen das Budget der Familie", async () => {
    await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();

    expect(estimateNutrition).toHaveBeenCalledTimes(1);
    expect(identifyMainIngredients).toHaveBeenCalledTimes(1);
    expect(profileRecipe).toHaveBeenCalledTimes(1);
    expect(assignStepIngredients).toHaveBeenCalledTimes(1);
    expect(await prisma.rateLimitLog.count({ where: budgetKey() })).toBe(4);
  });

  it("schreibt das Hauptzutaten-Urteil ans Rezept und gibt der KI die schon vergebenen Namen mit", async () => {
    vi.mocked(identifyMainIngredients).mockResolvedValueOnce(["Aubergine"]);
    const erstes = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    const gespeichert = await prisma.recipe.findUniqueOrThrow({ where: { id: erstes.id } });
    expect(gespeichert.mainIngredients).toEqual(["Aubergine"]);

    await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    expect(vi.mocked(identifyMainIngredients).mock.calls[1][2]).toContain("Aubergine");
  });

  it("speichert ueber dem Budget trotzdem, ohne Naehrwerte zu schaetzen", async () => {
    await budgetAusschoepfen();

    const rezept = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();

    expect(estimateNutrition).not.toHaveBeenCalled();
    expect(identifyMainIngredients).not.toHaveBeenCalled();
    expect(profileRecipe).not.toHaveBeenCalled();
    expect(assignStepIngredients).not.toHaveBeenCalled();
    expect(await prisma.recipe.findUnique({ where: { id: rezept.id } })).not.toBeNull();
  });

  it("raet ueber dem Budget keine Komponenten", async () => {
    await budgetAusschoepfen();

    await createRecipe(MEHRTEILIG, actor(), { autoClassifyComponents: true });
    await hintergrundAbwarten();

    expect(classifyComponentsWithAI).not.toHaveBeenCalled();
  });
});

describe("POST /api/agent/recipes (telefon-ai)", () => {
  it("antwortet ueber dem Budget unveraendert mit 201 und { id, title }", async () => {
    await budgetAusschoepfen();

    const res = await agentCreateRecipe(makeRequest("POST", "/api/agent/recipes", REZEPT));
    await hintergrundAbwarten();

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["id", "title"]);
    expect(body.title).toBe(REZEPT.title);
    expect(estimateNutrition).not.toHaveBeenCalled();
    expect(identifyMainIngredients).not.toHaveBeenCalled();
  });
});
