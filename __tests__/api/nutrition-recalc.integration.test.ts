/**
 * Nährwerte werden nachgerechnet, wenn sich die Grundlage ändert.
 *
 * Dieser Test existiert, weil am 2026-09-13 in Produktion eine
 * Zutaten-Änderung durchlief, ohne dass sich die Nährwerte bewegten — und
 * niemand feststellen konnte, warum: `estimateNutrition` verwarf seinen
 * Fehler stumm. Der Code-Pfad war am Ende in Ordnung, aber die
 * bestehenden Tests konnten das nicht zeigen: `after()` wirft ausserhalb
 * eines Request-Scopes, also lief die Hintergrundarbeit in Tests nie.
 *
 * Hier wird `after()` deshalb so ersetzt, dass es den Rückruf sofort
 * ausführt. Damit ist prüfbar, WANN nachgerechnet wird — und genauso
 * wichtig, wann nicht.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  return {
    prisma: new PrismaClient({
      adapter,
      transactionOptions: { maxWait: 10000, timeout: 30000 },
    }),
  };
});

// Die von `after()` gestarteten Promises. `vi.hoisted`, weil `vi.mock` vor
// alle Importe gehoben wird und sonst keine Variable aus dem Modul sieht.
const offeneHintergrundarbeit = vi.hoisted(() => [] as Promise<unknown>[]);

// `after()` fuehrt den Rueckruf hier sofort aus, statt nach der Antwort, und
// merkt sich das Promise, damit der Test genau darauf warten kann. Nur so ist
// die Hintergrundarbeit ueberhaupt beobachtbar; alles andere aus next/server
// bleibt echt.
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      offeneHintergrundarbeit.push(Promise.resolve(fn()));
    },
  };
});

vi.mock("@/lib/ai", () => ({ estimateNutrition: vi.fn() }));

import { estimateNutrition } from "@/lib/ai";
import { createRecipe, updateRecipe } from "@/lib/recipes";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
let ctx: TestContext;

const SCHAETZUNG = {
  caloriesPerServing: 500,
  proteinPerServing: 20,
  fatPerServing: 10,
  saturatedFatPerServing: 3,
  carbsPerServing: 40,
  sugarPerServing: 5,
  fiberPerServing: 8,
};

const BASIS = {
  title: "Nährwert-Testrezept",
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

/**
 * Warten, bis die als `after()` eingeplante Arbeit durch ist.
 *
 * Kein fester Sleep: der riet, wie lange Schätzung und DB-Schreiben dauern,
 * und lag gelegentlich daneben (#94). Stattdessen auf genau die Promises
 * warten — in einer Schleife, falls ein Rückruf selbst wieder `after()` ruft.
 */
async function hintergrundAbwarten() {
  while (offeneHintergrundarbeit.length > 0) {
    const laufend = offeneHintergrundarbeit.splice(0);
    await Promise.all(laufend);
  }
}

async function legeAn() {
  vi.mocked(estimateNutrition).mockResolvedValue(SCHAETZUNG);
  const rezept = await createRecipe(BASIS, { userId: ctx.user.id, familyId: ctx.familyId });
  await hintergrundAbwarten();
  vi.mocked(estimateNutrition).mockClear();
  return rezept.id;
}

function kalorien(id: string) {
  return prisma.recipe
    .findUnique({ where: { id }, select: { caloriesPerServing: true } })
    .then((r) => (r?.caloriesPerServing == null ? null : Number(r.caloriesPerServing)));
}

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
});

afterAll(async () => {
  await cleanupTestFamily(prisma, ctx.familyId);
  await prisma.$disconnect();
});

beforeEach(() => {
  vi.mocked(estimateNutrition).mockReset();
});

describe("Nährwerte beim Anlegen", () => {
  it("rechnet und schreibt sie", async () => {
    vi.mocked(estimateNutrition).mockResolvedValue(SCHAETZUNG);
    const rezept = await createRecipe(BASIS, { userId: ctx.user.id, familyId: ctx.familyId });
    await hintergrundAbwarten();

    expect(estimateNutrition).toHaveBeenCalledTimes(1);
    expect(await kalorien(rezept.id)).toBe(500);
  });
});

describe("Nährwerte beim Ändern", () => {
  const actor = () => ({ userId: ctx.user.id, familyId: ctx.familyId });

  it("rechnet nach, wenn sich die Zutaten ändern", async () => {
    const id = await legeAn();
    vi.mocked(estimateNutrition).mockResolvedValue({ ...SCHAETZUNG, caloriesPerServing: 777 });

    const patch = {
      ingredients: [
        { name: "Testaubergine", category: "Gemüse", amount: 600, unit: "g" as const },
        { name: "Testgochujang", category: "Sonstiges", amount: 1, unit: "el" as const },
      ],
    };
    await updateRecipe(id, patch, ["ingredients"], actor());
    await hintergrundAbwarten();

    expect(estimateNutrition).toHaveBeenCalledTimes(1);
    // Die Schätzung bekommt die NEUEN Zutaten zu sehen, nicht die alten.
    const [zutaten] = vi.mocked(estimateNutrition).mock.calls[0];
    expect(zutaten.map((z) => z.name).sort()).toEqual(["Testaubergine", "Testgochujang"]);
    expect(await kalorien(id)).toBe(777);
  });

  it("rechnet nach, wenn sich die Portionen ändern", async () => {
    const id = await legeAn();
    vi.mocked(estimateNutrition).mockResolvedValue({ ...SCHAETZUNG, caloriesPerServing: 250 });

    await updateRecipe(id, { servings: 4 }, ["servings"], actor());
    await hintergrundAbwarten();

    expect(estimateNutrition).toHaveBeenCalledTimes(1);
    expect(vi.mocked(estimateNutrition).mock.calls[0][1]).toBe(4);
    expect(await kalorien(id)).toBe(250);
  });

  it("rechnet NICHT nach, wenn nur die Zubereitung geändert wird", async () => {
    const id = await legeAn();

    await updateRecipe(id, { instructions: ["Ganz anders kochen"] }, ["instructions"], actor());
    await hintergrundAbwarten();

    // Das ist Absicht: ein anderer Wortlaut ändert keine Nährwerte, und der
    // Aufruf kostet Geld. Genau so lief die erste Änderung in Produktion.
    expect(estimateNutrition).not.toHaveBeenCalled();
    expect(await kalorien(id)).toBe(500);
  });

  it("lässt den alten Wert stehen, wenn die Schätzung fehlschlägt", async () => {
    const id = await legeAn();
    vi.mocked(estimateNutrition).mockResolvedValue(null);
    const warnungen = vi.spyOn(console, "warn").mockImplementation(() => {});

    await updateRecipe(
      id,
      { ingredients: [{ name: "Testaubergine", category: "Gemüse", amount: 300, unit: "g" }] },
      ["ingredients"],
      actor(),
    );
    await hintergrundAbwarten();

    expect(await kalorien(id)).toBe(500);
    // Und sagt Bescheid — das war der eigentliche Mangel: ein stiller
    // Fehlschlag sieht von aussen aus wie "es gab nichts zu tun".
    expect(warnungen).toHaveBeenCalledWith(expect.stringContaining(id));
    warnungen.mockRestore();
  });
});
