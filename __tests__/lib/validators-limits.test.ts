import { describe, it, expect } from "vitest";
import { createRecipeSchema, updateRecipeSchema, webUpdateRecipeSchema, RECIPE_LIMITS } from "@/lib/validators";

// Obergrenzen fuer Freitext-Felder und Listen (#92). Jede Grenze wird genau
// an der Grenze (gueltig) und eins darueber (ungueltig) geprueft — fuer das
// Anlegen und fuer das Aendern.

const base = {
  title: "Test",
  instructions: ["Schritt 1"],
  ingredients: [{ name: "Salz", amount: 1, unit: "prise" }],
};

const str = (n: number) => "a".repeat(n);
const list = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const ingredient = (name: string) => ({ name, amount: 1, unit: "g" });
const component = (overrides: Record<string, unknown> = {}) => ({
  name: "Sauce",
  ingredients: [{ name: "Salz" }],
  instructions: ["Ruehren"],
  ...overrides,
});

type Case = {
  name: string;
  /** Felder, die in einen gueltigen Datensatz eingesetzt werden. */
  at: Record<string, unknown>;
  over: Record<string, unknown>;
  /** Pfad des Fehlers, wenn eins darueber. */
  path: (string | number)[];
};

const L = RECIPE_LIMITS;

const cases: Case[] = [
  {
    name: `title <= ${L.titleMax} Zeichen`,
    at: { title: str(L.titleMax) },
    over: { title: str(L.titleMax + 1) },
    path: ["title"],
  },
  {
    name: `description <= ${L.descriptionMax} Zeichen`,
    at: { description: str(L.descriptionMax) },
    over: { description: str(L.descriptionMax + 1) },
    path: ["description"],
  },
  {
    name: `instructions <= ${L.instructionsMaxCount} Eintraege`,
    at: { instructions: list(L.instructionsMaxCount, (i) => `Schritt ${i}`) },
    over: { instructions: list(L.instructionsMaxCount + 1, (i) => `Schritt ${i}`) },
    path: ["instructions"],
  },
  {
    name: `instructions: Eintrag <= ${L.instructionMaxLength} Zeichen`,
    at: { instructions: [str(L.instructionMaxLength)] },
    over: { instructions: [str(L.instructionMaxLength + 1)] },
    path: ["instructions", 0],
  },
  {
    name: `tags <= ${L.tagsMaxCount} Eintraege`,
    at: { tags: list(L.tagsMaxCount, (i) => `tag${i}`) },
    over: { tags: list(L.tagsMaxCount + 1, (i) => `tag${i}`) },
    path: ["tags"],
  },
  {
    name: `tags: Tag <= ${L.tagMaxLength} Zeichen`,
    at: { tags: [str(L.tagMaxLength)] },
    over: { tags: [str(L.tagMaxLength + 1)] },
    path: ["tags", 0],
  },
  {
    name: `ingredients <= ${L.ingredientsMaxCount} Eintraege`,
    at: { ingredients: list(L.ingredientsMaxCount, (i) => ingredient(`Zutat ${i}`)) },
    over: { ingredients: list(L.ingredientsMaxCount + 1, (i) => ingredient(`Zutat ${i}`)) },
    path: ["ingredients"],
  },
  {
    name: `ingredients: Name <= ${L.ingredientNameMax} Zeichen`,
    at: { ingredients: [ingredient(str(L.ingredientNameMax))] },
    over: { ingredients: [ingredient(str(L.ingredientNameMax + 1))] },
    path: ["ingredients", 0, "name"],
  },
  {
    name: `components <= ${L.componentsMaxCount} Eintraege`,
    at: { components: list(L.componentsMaxCount, (i) => component({ name: `K${i}` })) },
    over: { components: list(L.componentsMaxCount + 1, (i) => component({ name: `K${i}` })) },
    path: ["components"],
  },
  {
    name: `components: Name <= ${L.componentNameMax} Zeichen`,
    at: { components: [component({ name: str(L.componentNameMax) })] },
    over: { components: [component({ name: str(L.componentNameMax + 1) })] },
    path: ["components", 0, "name"],
  },
  {
    name: `components: instructions <= ${L.instructionsMaxCount} Eintraege`,
    at: { components: [component({ instructions: list(L.instructionsMaxCount, (i) => `S${i}`) })] },
    over: { components: [component({ instructions: list(L.instructionsMaxCount + 1, (i) => `S${i}`) })] },
    path: ["components", 0, "instructions"],
  },
  {
    name: `components: instructions-Eintrag <= ${L.instructionMaxLength} Zeichen`,
    at: { components: [component({ instructions: [str(L.instructionMaxLength)] })] },
    over: { components: [component({ instructions: [str(L.instructionMaxLength + 1)] })] },
    path: ["components", 0, "instructions", 0],
  },
  {
    name: `components: Zutat-Name <= ${L.ingredientNameMax} Zeichen`,
    at: { components: [component({ ingredients: [{ name: str(L.ingredientNameMax) }] })] },
    over: { components: [component({ ingredients: [{ name: str(L.ingredientNameMax + 1) }] })] },
    path: ["components", 0, "ingredients", 0, "name"],
  },
  {
    name: `components: Zutaten <= ${L.ingredientsMaxCount} Eintraege`,
    at: { components: [component({ ingredients: list(L.ingredientsMaxCount, (i) => ({ name: `Z${i}` })) })] },
    over: { components: [component({ ingredients: list(L.ingredientsMaxCount + 1, (i) => ({ name: `Z${i}` })) })] },
    path: ["components", 0, "ingredients"],
  },
];

describe("RECIPE_LIMITS — createRecipeSchema", () => {
  for (const c of cases) {
    it(`${c.name}: genau an der Grenze gueltig`, () => {
      const result = createRecipeSchema.safeParse({ ...base, ...c.at });
      expect(result.success).toBe(true);
    });

    it(`${c.name}: eins darueber ungueltig`, () => {
      const result = createRecipeSchema.safeParse({ ...base, ...c.over });
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((i) => i.path)).toContainEqual(c.path);
    });
  }

  it(`sourceUrl <= ${L.sourceUrlMax} Zeichen: genau an der Grenze gueltig`, () => {
    const result = createRecipeSchema.safeParse({ ...base, sourceUrl: str(L.sourceUrlMax) });
    expect(result.success).toBe(true);
  });

  it(`sourceUrl <= ${L.sourceUrlMax} Zeichen: eins darueber ungueltig`, () => {
    const result = createRecipeSchema.safeParse({ ...base, sourceUrl: str(L.sourceUrlMax + 1) });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path)).toContainEqual(["sourceUrl"]);
  });

  it("sourceUrl bleibt Freitext (kein URL-Zwang)", () => {
    const result = createRecipeSchema.safeParse({ ...base, sourceUrl: "Omas Kochbuch, S. 12" });
    expect(result.success).toBe(true);
  });
});

describe("RECIPE_LIMITS — updateRecipeSchema erbt die Grenzen", () => {
  // Teil-Update: nur das eine Feld wird geschickt.
  for (const c of cases) {
    it(`${c.name}: genau an der Grenze gueltig`, () => {
      const result = updateRecipeSchema.safeParse(c.at);
      expect(result.success).toBe(true);
    });

    it(`${c.name}: eins darueber ungueltig`, () => {
      const result = updateRecipeSchema.safeParse(c.over);
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((i) => i.path)).toContainEqual(c.path);
    });
  }

  it("sourceUrl ist im Update nicht aenderbar und wird verworfen (unveraendert)", () => {
    const result = updateRecipeSchema.safeParse({ sourceUrl: str(L.sourceUrlMax + 1) });
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty("sourceUrl");
  });

  it("the web update accepts sourceUrl up to the create limit, and null (#421)", () => {
    expect(webUpdateRecipeSchema.parse({ sourceUrl: str(L.sourceUrlMax) }).sourceUrl).toHaveLength(L.sourceUrlMax);
    expect(webUpdateRecipeSchema.parse({ sourceUrl: null })).toEqual(expect.objectContaining({ sourceUrl: null }));
    const tooLong = webUpdateRecipeSchema.safeParse({ sourceUrl: str(L.sourceUrlMax + 1) });
    expect(tooLong.error?.issues.map((i) => i.path)).toContainEqual(["sourceUrl"]);
  });
});
