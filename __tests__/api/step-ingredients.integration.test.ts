/**
 * Zuordnung Schritt -> Zutaten fuer die Koch-Ansicht (#221): Anlegen und
 * Aendern speichern bzw. erneuern sie, ein Modellfehler laesst das Speichern
 * durch, und die Detail-Route liefert das Feld mit. Das Modell ist gemockt.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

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
  assignStepIngredients: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (m: string) => new Response(JSON.stringify({ error: m }), { status: 400 }),
}));

import { assignStepIngredients } from "@/lib/ai";
import { requireFamily } from "@/lib/auth-helpers";
import { createRecipe, updateRecipe } from "@/lib/recipes";
import { GET } from "@/app/api/recipes/[id]/route";
import { buildCookView, type CookRecipeInput } from "@/lib/cook-view";
import { hasCurrentAssignment, storedStepsForTab } from "@/lib/step-ingredients";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  makeRequest,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });

const REZEPT = {
  title: "Kuerbissuppe Zuordnung",
  servings: 2,
  instructions: ["Kürbis würfeln.", "Mit Salz und Pfeffer würzen."],
  tags: ["test"],
  ingredients: [
    { name: "Hokkaido Zuordnung", category: "Gemüse", amount: 1, unit: "stueck" as const },
    { name: "Salz, Pfeffer Zuordnung", category: "Gewürze", amount: 1, unit: "stueck" as const },
  ],
  source: "manual" as const,
  language: "de" as const,
};

async function hintergrundAbwarten() {
  while (offeneHintergrundarbeit.length > 0) {
    await Promise.all(offeneHintergrundarbeit.splice(0));
  }
}

async function ansicht(id: string) {
  const r = await prisma.recipe.findUniqueOrThrow({
    where: { id },
    include: { ingredients: { include: { ingredient: true } } },
  });
  return { raw: r.stepIngredients, view: buildCookView(r as unknown as CookRecipeInput) };
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

beforeEach(async () => {
  vi.mocked(assignStepIngredients).mockReset().mockResolvedValue(null);
  vi.mocked(requireFamily).mockResolvedValue(ctx.user);
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

describe("Rezept anlegen", () => {
  it("speichert die vom Modell gelieferte Zuordnung mit Fingerabdruck", async () => {
    vi.mocked(assignStepIngredients).mockResolvedValueOnce([[[0], [1]]]);
    const rezept = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();

    const [title, tabs] = vi.mocked(assignStepIngredients).mock.calls[0];
    expect(title).toBe(REZEPT.title);
    expect(tabs).toHaveLength(1);
    expect(tabs[0].steps).toEqual(REZEPT.instructions);
    expect(tabs[0].ingredients).toHaveLength(2);

    const { raw, view } = await ansicht(rezept.id);
    expect(hasCurrentAssignment(raw, view)).toBe(true);
    expect(storedStepsForTab(raw, 0, view.tabs[0])).toEqual([[0], [1]]);
  });

  it("speichert das Rezept auch, wenn das Modell fehlschlaegt (null)", async () => {
    const rezept = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    const gespeichert = await prisma.recipe.findUniqueOrThrow({ where: { id: rezept.id } });
    expect(gespeichert.title).toBe(REZEPT.title);
    expect(gespeichert.stepIngredients).toBeNull();
  });

  it("speichert das Rezept auch, wenn der Modellaufruf wirft", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(assignStepIngredients).mockRejectedValueOnce(new Error("kein Schluessel"));
    const rezept = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    const gespeichert = await prisma.recipe.findUniqueOrThrow({ where: { id: rezept.id } });
    expect(gespeichert.stepIngredients).toBeNull();
    err.mockRestore();
  });

  it("legt je Komponente mit eigenen Schritten einen Reiter an", async () => {
    vi.mocked(assignStepIngredients).mockResolvedValueOnce([[[0]], [[0]]]);
    const rezept = await createRecipe(
      {
        ...REZEPT,
        title: "Zweiteilig Zuordnung",
        components: [
          { name: "Teig", ingredients: [{ name: "Mehl Zuordnung" }], instructions: ["Mehl sieben."] },
          { name: "Soße", ingredients: [{ name: "Tomate Zuordnung" }], instructions: ["Tomate kochen."] },
        ],
      },
      actor()
    );
    await hintergrundAbwarten();
    const tabs = vi.mocked(assignStepIngredients).mock.calls[0][1];
    expect(tabs.map((t) => t.name)).toEqual(["Teig", "Soße"]);
    const { raw, view } = await ansicht(rezept.id);
    expect(view.tabs).toHaveLength(2);
    expect(hasCurrentAssignment(raw, view)).toBe(true);
  });
});

describe("Rezept ändern", () => {
  async function angelegt() {
    vi.mocked(assignStepIngredients).mockResolvedValueOnce([[[0], [1]]]);
    const rezept = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();
    vi.mocked(assignStepIngredients).mockClear();
    return rezept;
  }

  it("rechnet neu, wenn sich die Schritte ändern, und macht die alte Zuordnung vorher unbrauchbar", async () => {
    const rezept = await angelegt();
    vi.mocked(assignStepIngredients).mockResolvedValueOnce([[[0], [], [1]]]);
    await updateRecipe(
      rezept.id,
      { instructions: ["Kürbis würfeln.", "Anbraten.", "Mit Salz und Pfeffer würzen."] },
      ["instructions"],
      actor()
    );
    await hintergrundAbwarten();
    expect(assignStepIngredients).toHaveBeenCalledTimes(1);
    const { raw, view } = await ansicht(rezept.id);
    expect(storedStepsForTab(raw, 0, view.tabs[0])).toEqual([[0], [], [1]]);
  });

  it("lässt eine veraltete Zuordnung liegen, wenn das Modell beim Ändern ausfällt, und die Ansicht ignoriert sie", async () => {
    const rezept = await angelegt();
    await updateRecipe(rezept.id, { instructions: ["Ganz anders."] }, ["instructions"], actor());
    await hintergrundAbwarten();
    const { raw, view } = await ansicht(rezept.id);
    expect(raw).not.toBeNull();
    expect(storedStepsForTab(raw, 0, view.tabs[0])).toBeNull();
    expect(hasCurrentAssignment(raw, view)).toBe(false);
  });

  it("rechnet neu, wenn sich die Zutaten ändern", async () => {
    const rezept = await angelegt();
    vi.mocked(assignStepIngredients).mockResolvedValueOnce([[[1], [2]]]);
    await updateRecipe(
      rezept.id,
      {
        ingredients: [
          { name: "Öl Zuordnung", category: "Sonstiges", amount: 1, unit: "el" },
          ...REZEPT.ingredients,
        ],
      },
      ["ingredients"],
      actor()
    );
    await hintergrundAbwarten();
    expect(assignStepIngredients).toHaveBeenCalledTimes(1);
    const { raw, view } = await ansicht(rezept.id);
    expect(storedStepsForTab(raw, 0, view.tabs[0])).toEqual([[1], [2]]);
  });

  it("rechnet neu, wenn sich die Komponenten ändern", async () => {
    const rezept = await angelegt();
    await updateRecipe(
      rezept.id,
      { components: [{ name: "Alles", ingredients: [{ name: "Hokkaido Zuordnung" }], instructions: ["Kürbis würfeln."] }] },
      ["components"],
      actor()
    );
    await hintergrundAbwarten();
    expect(assignStepIngredients).toHaveBeenCalledTimes(1);
  });

  it("rechnet nicht neu bei Änderungen, die die Ansicht nicht betreffen", async () => {
    const rezept = await angelegt();
    await updateRecipe(rezept.id, { rating: 4, title: "Neuer Titel Zuordnung" }, ["rating", "title"], actor());
    await hintergrundAbwarten();
    expect(assignStepIngredients).not.toHaveBeenCalled();
  });
});

describe("GET /api/recipes/[id]", () => {
  it("liefert die Zuordnung mit", async () => {
    vi.mocked(assignStepIngredients).mockResolvedValueOnce([[[0], [1]]]);
    const rezept = await createRecipe(REZEPT, actor());
    await hintergrundAbwarten();

    const res = await GET(makeRequest("GET", `/api/recipes/${rezept.id}`), {
      params: Promise.resolve({ id: rezept.id }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stepIngredients).toMatchObject({ version: 1 });
    expect(body.stepIngredients.tabs[0].steps).toEqual([[0], [1]]);
  });
});
