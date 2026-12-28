/**
 * Rezept ändern lässt `components` nicht veraltet stehen (#379).
 *
 * Ändert `updateRecipe` Zutaten oder Schritte wirklich und der Aufrufer
 * schickt keine Komponenten mit, wird `components` geleert und im Hintergrund
 * neu zerlegt. Unverändertes Speichern lässt sie stehen. Das Modell ist
 * gemockt; Datenbank und Validatoren sind echt.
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
  estimateNutrition: vi.fn().mockResolvedValue(null),
  classifyComponentsWithAI: vi.fn(),
  identifyMainIngredients: vi.fn().mockResolvedValue(null),
  profileRecipe: vi.fn().mockResolvedValue(null),
  assignStepIngredients: vi.fn().mockResolvedValue(null),
}));

import { classifyComponentsWithAI, assignStepIngredients } from "@/lib/ai";
import { createRecipe, updateRecipe } from "@/lib/recipes";
import { updateRecipeSchema } from "@/lib/validators";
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
const zutat = (name: string, amount = 1) => ({
  name: `${name} ${suffix}`,
  category: "Sonstiges",
  amount,
  unit: "stueck" as const,
});

const ZUTATEN = ["Brötchen", "Patty", "Käse", "Kartoffeln", "Öl", "Joghurt", "Gurke"].map((n) => zutat(n));
const SCHRITTE = ["Patty braten.", "Kartoffeln frittieren.", "Dip rühren."];
const ALT = [
  { name: "Burger", ingredients: [{ name: ZUTATEN[0].name }], instructions: ["Patty braten."] },
];

async function hintergrundAbwarten() {
  while (offeneHintergrundarbeit.length > 0) {
    await Promise.all(offeneHintergrundarbeit.splice(0));
  }
}

const zerlegung = (namen: string[]) =>
  vi.mocked(classifyComponentsWithAI).mockResolvedValue([
    { name: namen[0], ingredientIndices: [0, 1, 2] },
    { name: namen[1], ingredientIndices: [3, 4, 5, 6] },
  ]);

async function anlegen(title: string, parts: typeof ALT | null = ALT) {
  const r = await createRecipe(
    {
      title,
      servings: 2,
      instructions: SCHRITTE,
      tags: [],
      ingredients: ZUTATEN,
      components: parts ?? undefined,
      source: "manual",
      language: "de",
    },
    actor()
  );
  await hintergrundAbwarten();
  return r.id;
}

const components = async (id: string) =>
  (await prisma.recipe.findUniqueOrThrow({ where: { id } })).components as { name: string }[] | null;

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

beforeEach(async () => {
  vi.mocked(classifyComponentsWithAI).mockReset().mockResolvedValue(null);
  vi.mocked(assignStepIngredients).mockReset().mockResolvedValue(null);
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: { userId: `family:${ctx.familyId}` } });
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.ingredient.deleteMany({ where: { name: { endsWith: suffix } } });
  await prisma.$disconnect();
});

describe("updateRecipe und components (#379)", () => {
  it("leert die Komponenten sofort, wenn sich eine Menge ändert, und zerlegt danach neu", async () => {
    const id = await anlegen("Burger mit Pommes und Dip");
    expect(await components(id)).toEqual(ALT);
    zerlegung(["Burger", "Pommes"]);

    const neu = ZUTATEN.map((z, i) => (i === 1 ? { ...z, amount: 3 } : z));
    await updateRecipe(id, { ingredients: neu } as never, ["ingredients"], actor());
    // Bevor der Hintergrund läuft: flache Liste, keine alten Mengen.
    expect(await components(id)).toBeNull();

    await hintergrundAbwarten();
    expect((await components(id))?.map((c) => c.name)).toEqual(["Burger", "Pommes"]);
  });

  it("leert die Komponenten auch bei geänderten Schritten, und die Schritt-Zutaten folgen erst danach", async () => {
    const id = await anlegen("Burger mit Pommes und Dip");
    zerlegung(["Burger", "Pommes"]);
    vi.mocked(assignStepIngredients).mockClear();
    vi.mocked(assignStepIngredients).mockImplementation(async () => {
      // Zum Zeitpunkt der Zuordnung stehen die neuen Komponenten schon.
      expect((await components(id))?.map((c) => c.name)).toEqual(["Burger", "Pommes"]);
      return null;
    });

    await updateRecipe(id, { instructions: ["Neu braten."] } as never, ["instructions"], actor());
    expect(await components(id)).toBeNull();
    await hintergrundAbwarten();

    expect(vi.mocked(assignStepIngredients)).toHaveBeenCalledTimes(1);
  });

  it("lässt die Komponenten stehen bei neuem Titel, anderen Tags oder gleichen Zutaten und Schritten", async () => {
    const id = await anlegen("Burger mit Pommes und Dip");
    zerlegung(["Neu", "Neu2"]);

    await updateRecipe(id, { title: "Burger mit Pommes und Soße" } as never, ["title"], actor());
    await updateRecipe(id, { tags: ["schnell"] } as never, ["tags"], actor());
    // Dieselben Werte noch einmal geschickt, wie es das Formular tut.
    await updateRecipe(
      id,
      { ingredients: ZUTATEN, instructions: SCHRITTE } as never,
      ["ingredients", "instructions"],
      actor()
    );
    await hintergrundAbwarten();

    expect(await components(id)).toEqual(ALT);
    expect(vi.mocked(classifyComponentsWithAI)).not.toHaveBeenCalled();
  });

  it("kommt mit Mengen wie 0.333 und 1/3 zurecht: unverändert speichern ändert nichts, eine Änderung zerlegt neu", async () => {
    const drittel = ZUTATEN.map((z, i) => (i === 0 ? { ...z, amount: 1 / 3 } : i === 1 ? { ...z, amount: 0.333 } : z));
    const r = await createRecipe(
      { title: "Burger mit Pommes und Dip", servings: 2, instructions: SCHRITTE, tags: [], ingredients: drittel,
        components: ALT, source: "manual", language: "de" },
      actor()
    );
    await hintergrundAbwarten();
    await updateRecipe(r.id, { ingredients: drittel } as never, ["ingredients"], actor());
    expect(await components(r.id)).toEqual(ALT);

    zerlegung(["Burger", "Pommes"]);
    await updateRecipe(r.id, { ingredients: drittel.map((z, i) => (i === 2 ? { ...z, amount: 0.667 } : z)) } as never, ["ingredients"], actor());
    await hintergrundAbwarten();
    expect((await components(r.id))?.map((c) => c.name)).toEqual(["Burger", "Pommes"]);
  });

  it("zählt eine andere Reihenfolge der Zutaten als Änderung", async () => {
    const id = await anlegen("Burger mit Pommes und Dip");
    await updateRecipe(id, { ingredients: [...ZUTATEN].reverse() } as never, ["ingredients"], actor());
    expect(await components(id)).toBeNull();
    await hintergrundAbwarten();
  });

  it("nimmt mitgeschickte Komponenten unverändert", async () => {
    const id = await anlegen("Burger mit Pommes und Dip");
    const eigene = [{ name: "Eigene", ingredients: [{ name: ZUTATEN[0].name }], instructions: ["x"] }];
    await updateRecipe(
      id,
      { ingredients: [...ZUTATEN].reverse(), components: eigene } as never,
      ["ingredients", "components"],
      actor()
    );
    await hintergrundAbwarten();
    expect(await components(id)).toEqual(eigene);
    expect(vi.mocked(classifyComponentsWithAI)).not.toHaveBeenCalled();
  });

  it("lässt die Komponenten leer, wenn der Titel keine Aufteilung nahelegt", async () => {
    const id = await anlegen("Burger");
    await updateRecipe(id, { instructions: ["Anders."] } as never, ["instructions"], actor());
    await hintergrundAbwarten();
    expect(await components(id)).toBeNull();
    expect(vi.mocked(classifyComponentsWithAI)).not.toHaveBeenCalled();
  });

  it("splits a recipe with tabs again although its title is plain (#419)", async () => {
    const id = await anlegen("Lasagne", [...ALT, { name: "Dip", ingredients: [{ name: ZUTATEN[5].name }], instructions: ["Dip rühren."] }]);
    zerlegung(["Soße", "Teig"]);
    await updateRecipe(id, { ingredients: ZUTATEN.slice(0, 5) } as never, ["ingredients"], actor());
    await hintergrundAbwarten();

    // Five ingredients: below the threshold the heuristic would have asked for.
    expect(vi.mocked(classifyComponentsWithAI)).toHaveBeenCalledTimes(1);
    expect((await components(id))?.map((c) => c.name)).toEqual(["Soße", "Teig"]);
  });

  it("does not split a recipe without tabs and with a plain title (#419)", async () => {
    const id = await anlegen("Lasagne", null);
    zerlegung(["Soße", "Teig"]);
    await updateRecipe(id, { ingredients: ZUTATEN.slice(0, 5) } as never, ["ingredients"], actor());
    await hintergrundAbwarten();

    expect(vi.mocked(classifyComponentsWithAI)).not.toHaveBeenCalled();
    expect(await components(id)).toBeNull();
  });

  it("verwirft ein Ergebnis, wenn sich das Rezept während des Modellaufrufs geändert hat", async () => {
    const id = await anlegen("Burger mit Pommes und Dip");
    let zweiterLauf: Promise<unknown> | undefined;
    vi.mocked(classifyComponentsWithAI)
      .mockImplementationOnce(async () => {
        // Während der ersten Zerlegung speichert jemand erneut andere Schritte.
        zweiterLauf = updateRecipe(id, { instructions: ["Dritte Fassung."] } as never, ["instructions"], actor());
        await zweiterLauf;
        return [
          { name: "Veraltet", ingredientIndices: [0, 1, 2] },
          { name: "Veraltet 2", ingredientIndices: [3, 4, 5, 6] },
        ];
      })
      // Die Zerlegung der neueren Fassung liefert nichts: es bleibt die flache Liste.
      .mockResolvedValueOnce(null);

    await updateRecipe(id, { instructions: ["Zweite Fassung."] } as never, ["instructions"], actor());
    await hintergrundAbwarten();

    expect(await components(id)).toBeNull();
  });
});

describe("Alte Zutatennamen mit Leerraum (#401)", () => {
  it("eine reine Titeländerung aus dem Formular lässt die Komponenten stehen", async () => {
    const zweiTeile = [
      { name: "Salat", ingredients: [{ name: `Tomate ${suffix} ` }], instructions: ["Schneiden."] },
      { name: "Dressing", ingredients: [{ name: `Öl ${suffix}` }], instructions: ["Rühren."] },
    ];
    const id = (
      await createRecipe(
        {
          title: "Alt",
          servings: 2,
          instructions: SCHRITTE,
          tags: [],
          ingredients: [zutat("Tomate"), zutat("Öl")],
          components: zweiTeile,
          source: "manual",
          language: "de",
        },
        actor()
      )
    ).id;
    await hintergrundAbwarten();
    // Am Schema vorbei, wie vor dem Trimmen gespeichert.
    const row = await prisma.recipeIngredient.findFirstOrThrow({ where: { recipeId: id, position: 0 } });
    await prisma.ingredient.update({ where: { id: row.ingredientId }, data: { name: `Tomate ${suffix} ` } });

    // Das Formular schickt alle Felder, die Namen so, wie sie geladen wurden;
    // das Schema der Route trimmt sie.
    const patch = updateRecipeSchema.parse({
      title: "Neuer Titel",
      servings: 2,
      instructions: SCHRITTE,
      ingredients: [{ ...zutat("Tomate"), name: `Tomate ${suffix} ` }, zutat("Öl")],
    });
    await updateRecipe(id, patch, ["title", "servings", "instructions", "ingredients"], actor());
    await hintergrundAbwarten();

    expect(await components(id)).toEqual(zweiTeile);
  });
});
