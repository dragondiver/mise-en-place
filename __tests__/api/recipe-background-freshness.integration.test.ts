/**
 * Ein älterer Hintergrundjob überschreibt keine neueren Daten, und ein Fehler
 * beim Nährwert-Schreiben kippt das PUT nicht (#401). Das Modell ist gemockt;
 * "während des Modellaufrufs geändert" stellt der Mock selbst her.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

const jobs = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      jobs.push(Promise.resolve(fn()));
    },
  };
});

vi.mock("@/lib/ai", () => ({
  estimateNutrition: vi.fn(),
  identifyMainIngredients: vi.fn(),
  profileRecipe: vi.fn(),
  assignStepIngredients: vi.fn().mockResolvedValue(null),
  classifyComponentsWithAI: vi.fn().mockResolvedValue(null),
}));

import { estimateNutrition, identifyMainIngredients, profileRecipe } from "@/lib/ai";
import { createRecipe, updateRecipe } from "@/lib/recipes";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;
const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });
const suffix = Math.random().toString(36).slice(2, 8);
const zutat = (name: string) => ({ name: `${name} ${suffix}`, category: "Sonstiges", amount: 1, unit: "stueck" as const });

const schaetzung = (kcal: number) => ({
  caloriesPerServing: kcal,
  proteinPerServing: 20,
  fatPerServing: 10,
  saturatedFatPerServing: 3,
  carbsPerServing: 40,
  sugarPerServing: 5,
  fiberPerServing: 8,
});

async function settle() {
  while (jobs.length > 0) await Promise.all(jobs.splice(0));
}

const anlegen = () =>
  createRecipe(
    { title: "Frische", servings: 2, instructions: ["Kochen"], tags: [], ingredients: [zutat("Alt")], source: "manual", language: "de" },
    actor(),
  );

const lesen = (id: string) => prisma.recipe.findUniqueOrThrow({ where: { id } });

/** Die Antwort des Modells zurückhalten, bis der Test sie freigibt. */
function angehalten<T>(value: T) {
  let release!: () => void;
  let started!: () => void;
  const running = new Promise<void>((r) => (started = r));
  const gate = new Promise<void>((r) => (release = r));
  return {
    running,
    release,
    impl: async () => {
      started();
      await gate;
      return value;
    },
  };
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

beforeEach(async () => {
  vi.mocked(estimateNutrition).mockReset().mockResolvedValue(null);
  vi.mocked(identifyMainIngredients).mockReset().mockResolvedValue(null);
  vi.mocked(profileRecipe).mockReset().mockResolvedValue(null);
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { endsWith: suffix } } });
  await prisma.$disconnect();
});

describe("Hintergrundjobs und neuere Änderungen (#401)", () => {
  it("Nährwerte: der ältere Job schreibt nicht über den neueren", async () => {
    const alt = angehalten(schaetzung(111));
    vi.mocked(estimateNutrition).mockImplementationOnce(alt.impl).mockResolvedValue(schaetzung(999));
    const { id } = await anlegen();
    await alt.running;
    const altJobs = jobs.splice(0);

    await updateRecipe(id, { servings: 4 }, ["servings"], actor());
    await settle();
    alt.release();
    await Promise.all(altJobs);

    expect(Number((await lesen(id)).caloriesPerServing)).toBe(999);
  });

  it("Hauptzutaten: der ältere Job schreibt nicht über den neueren", async () => {
    const alt = angehalten(["Alt"]);
    vi.mocked(identifyMainIngredients).mockImplementationOnce(alt.impl).mockResolvedValue(["Neu"]);
    const { id } = await anlegen();
    await alt.running;
    const altJobs = jobs.splice(0);

    await updateRecipe(id, { ingredients: [zutat("Neu")] }, ["ingredients"], actor());
    await settle();
    alt.release();
    await Promise.all(altJobs);

    expect((await lesen(id)).mainIngredients).toEqual(["Neu"]);
  });

  it("Profil: der ältere Job schreibt nicht über den neueren", async () => {
    const profil = (month: number) => ({ cuisine: null, diet: null, seasonMonths: [month] });
    const alt = angehalten(profil(1));
    vi.mocked(profileRecipe).mockImplementationOnce(alt.impl).mockResolvedValue(profil(7));
    const { id } = await anlegen();
    await alt.running;
    const altJobs = jobs.splice(0);

    await updateRecipe(id, { title: "Frische, neu" }, ["title"], actor());
    await settle();
    alt.release();
    await Promise.all(altJobs);

    expect((await lesen(id)).seasonMonths).toEqual([7]);
  });

  it("eine reine Titeländerung lässt den laufenden Hauptzutaten-Job gelten", async () => {
    const alt = angehalten(["Alt"]);
    vi.mocked(identifyMainIngredients).mockImplementationOnce(alt.impl);
    const { id } = await anlegen();
    await alt.running;
    const altJobs = jobs.splice(0);

    await updateRecipe(id, { title: "Anderer Titel" }, ["title"], actor());
    await settle();
    alt.release();
    await Promise.all(altJobs);

    expect((await lesen(id)).mainIngredients).toEqual(["Alt"]);
  });

  it("PUT mit awaitNutrition gelingt, auch wenn das Nährwert-Schreiben scheitert", async () => {
    const { id } = await anlegen();
    await settle();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(estimateNutrition).mockRejectedValue(new Error("kaputt"));

    const recipe = await updateRecipe(id, { servings: 6 }, ["servings"], actor(), { awaitNutrition: true });

    expect(recipe?.servings).toBe(6);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
