/**
 * Gemeinsame Rezept-Logik für alle drei Aufrufer: die Browser-Routen
 * (`/api/recipes`), den Agenten-Pfad fürs KI-Telefon (`/api/agent/recipes`)
 * und die MCP-Werkzeuge (`/api/mcp`).
 *
 * Vorher stand das Anlegen und Ändern zweimal fast identisch in den beiden
 * Routen. Der MCP-Connector wäre die dritte Kopie geworden — deshalb hier.
 *
 * Wer aufruft, entscheidet nur noch über zwei Dinge: als wer gehandelt wird
 * (`Actor`) und ob die teuren Zusatzschritte laufen sollen
 * (Komponenten-Klassifikation, Nährwerte).
 */
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { estimateNutrition, identifyMainIngredients, profileRecipe } from "@/lib/ai";
import { rankSimilarRecipes, type SimilarRecipe } from "@/lib/kochbuch";
import { expandSearchTerms } from "@/lib/kochbuch-gruppen";
import { allowAiEnrichment } from "@/lib/ai-budget";
import { buildCookView, type CookRecipeInput } from "@/lib/cook-view";
import { computeStepIngredients } from "@/lib/step-ingredients-ai";
import { assignTabOf, hasCurrentAssignment, tabFingerprint } from "@/lib/step-ingredients";
import { classifyRecipeComponents, shouldClassifyComponents } from "@/lib/component-classification";
import { INGREDIENT_ORDER } from "@/lib/ingredient-order";
import { PROTEINREICH_TAG, syncProteinreichTag } from "@/lib/nutrition-helpers";
import { RECIPE_LIMITS, type createRecipeSchema, type updateRecipeSchema } from "@/lib/validators";
import type { Cuisine } from "@/lib/cuisines";
import type { z } from "zod";

export type Actor = { userId: string; familyId: string };

export type CreateRecipeInput = z.infer<typeof createRecipeSchema>;
/**
 * `cuisine` kommt nur über die Weboberfläche (`webUpdateRecipeSchema`): `null`
 * heißt "keine Küche". Wer es schickt, setzt die Küche von Hand (#157).
 */
export type UpdateRecipeInput = z.infer<typeof updateRecipeSchema> & {
  cuisine?: Cuisine | null;
  /** Web UI only, see `webUpdateRecipeSchema` (#421). */
  sourceUrl?: string | null;
};

/** Include-Shape, den alle Leser teilen — sonst driften die Antworten auseinander. */
const RECIPE_INCLUDE = {
  tags: { include: { tag: true } },
  ingredients: { include: { ingredient: true }, orderBy: INGREDIENT_ORDER },
} satisfies Prisma.RecipeInclude;

export type RecipeWithRelations = Prisma.RecipeGetPayload<{ include: typeof RECIPE_INCLUDE }>;

/** Die Grundlage der Nährwerte, so wie sie in der Datenbank steht. */
async function loadNutritionBasis(recipeId: string, db: Prisma.TransactionClient = prisma) {
  const r = await db.recipe.findUnique({
    where: { id: recipeId },
    select: {
      servings: true,
      ingredients: {
        select: { amount: true, unit: true, ingredient: { select: { name: true } } },
        orderBy: INGREDIENT_ORDER,
      },
    },
  });
  if (!r) return null;
  return {
    servings: r.servings,
    ingredients: r.ingredients.map((i) => ({ name: i.ingredient.name, amount: Number(i.amount), unit: i.unit as string })),
  };
}

/**
 * Nährwerte schätzen und ans Rezept schreiben. Gibt zurück, ob etwas
 * geschrieben wurde. Ändern sich Zutaten oder Portionen während des
 * Modellaufrufs, wird das Ergebnis verworfen: der Lauf der neueren Änderung
 * schreibt.
 */
async function writeNutrition(recipeId: string, familyId: string): Promise<boolean> {
  if (!(await allowAiEnrichment(familyId, `Naehrwerte fuer ${recipeId}`))) return false;
  const basis = await loadNutritionBasis(recipeId);
  if (!basis) return false;
  const nutrition = await estimateNutrition(basis.ingredients, basis.servings);
  if (!nutrition) {
    // estimateNutrition schluckt seine Fehler und gibt null zurueck. Ohne
    // diese Zeile bliebe am Rezept einfach der alte Wert stehen, und
    // niemand erfuehre je, dass nachgerechnet werden sollte.
    console.warn(`[recipes] Keine Naehrwert-Schaetzung fuer ${recipeId} — alter Wert bleibt stehen`);
    return false;
  }
  return prisma.$transaction(async (tx) => {
    const now = await loadNutritionBasis(recipeId, tx);
    if (
      !now ||
      now.servings !== basis.servings ||
      !sameContent({ ...basis, instructions: [] }, { ...now, instructions: [] })
    ) {
      return false;
    }
    await tx.recipe.update({
      where: { id: recipeId },
      data: {
        caloriesPerServing: nutrition.caloriesPerServing,
        proteinPerServing: nutrition.proteinPerServing,
        fatPerServing: nutrition.fatPerServing,
        saturatedFatPerServing: nutrition.saturatedFatPerServing,
        carbsPerServing: nutrition.carbsPerServing,
        sugarPerServing: nutrition.sugarPerServing,
        fiberPerServing: nutrition.fiberPerServing,
      },
    });
    await syncProteinreichTag(recipeId, nutrition.proteinPerServing, nutrition.caloriesPerServing, tx);
    return true;
  });
}

/**
 * Nährwerte im Hintergrund nachrechnen.
 *
 * Das Rezept steht auch ohne sie — deshalb bleibt ein Fehlschlag hier
 * folgenlos für den Aufrufer. Folgenlos heisst aber nicht lautlos: weil die
 * Arbeit erst nach der Antwort läuft, ist ein stiller Fehlschlag von aussen
 * ununterscheidbar davon, dass gar nicht nachgerechnet werden musste. Jede
 * der drei Abbruchstellen meldet sich deshalb im Log.
 */
function scheduleNutrition(recipeId: string, familyId: string): void {
  try {
    after(async () => {
      try {
        await writeNutrition(recipeId, familyId);
      } catch (err) {
        // Laeuft nach der Antwort: wer hier nicht protokolliert, verliert
        // den Fehler vollstaendig.
        console.error(`[recipes] Naehrwerte fuer ${recipeId} fehlgeschlagen:`, err);
      }
    });
  } catch (err) {
    // `after()` wirft ausserhalb eines Request-Scopes. In den Tests ist das
    // der Normalfall und keine Meldung wert — im Betrieb hiesse es, dass
    // die Naehrwerte gar nicht erst eingeplant wurden.
    if (process.env.NODE_ENV !== "test") {
      console.error(`[recipes] Naehrwerte fuer ${recipeId} nicht eingeplant:`, err);
    }
  }
}

/** Hat das Rezept noch diese Zutaten (in dieser Reihenfolge) und, falls angegeben, diesen Titel? */
async function isCurrent(recipeId: string, ingredientNames: string[], title?: string): Promise<boolean> {
  const r = await prisma.recipe.findUnique({
    where: { id: recipeId },
    select: {
      title: true,
      ingredients: { select: { ingredient: { select: { name: true } } }, orderBy: INGREDIENT_ORDER },
    },
  });
  if (!r || (title !== undefined && r.title !== title)) return false;
  return (
    r.ingredients.length === ingredientNames.length &&
    r.ingredients.every((ri, i) => ri.ingredient.name === ingredientNames[i])
  );
}

/**
 * Hauptzutaten, Küche, Diät und Saison fürs Kochbuch im Hintergrund beurteilen
 * (#169, #157). Wie die Nährwerte: Das Rezept steht auch ohne sie. Bei einem
 * Fehlschlag bleibt das alte Urteil stehen, ein neues Rezept erscheint als
 * "noch nicht eingeordnet" bzw. "unbekannt". Das Profil (Küche, Diät, Saison)
 * bekommt die frischen Hauptzutaten mit, denn die Saison richtet sich nach
 * ihnen; jeder der beiden Modellaufrufe zählt gegen das Budget.
 * `judgeMain: false` (nur der Titel hat sich geändert) lässt die Hauptzutaten
 * stehen und beurteilt nur das Profil neu.
 * Geschrieben wird nur, wenn das Rezept noch dem Stand entspricht, für den
 * geurteilt wurde. Die Hauptzutaten prüfen dabei nur die Zutaten: Eine reine
 * Titeländerung beurteilt sie nicht neu, ein Verwerfen ließe sie leer.
 */
function scheduleMainIngredients(
  recipeId: string,
  familyId: string,
  title: string,
  ingredientNames: string[],
  judgeMain: boolean = true
): void {
  try {
    after(async () => {
      let mainIngredients: string[] | null = null;
      try {
        if (judgeMain && (await allowAiEnrichment(familyId, `Hauptzutaten fuer ${recipeId}`))) {
          const others = await prisma.recipe.findMany({
            where: { familyId, id: { not: recipeId } },
            select: { mainIngredients: true },
          });
          const known = [...new Set(others.flatMap((r) => r.mainIngredients))];
          const names = await identifyMainIngredients(title, ingredientNames, known);
          if (!names) {
            console.warn(`[recipes] Keine Hauptzutaten fuer ${recipeId} — altes Urteil bleibt stehen`);
          } else if (await isCurrent(recipeId, ingredientNames)) {
            await prisma.recipe.update({ where: { id: recipeId }, data: { mainIngredients: names } });
            mainIngredients = names;
          }
        }
      } catch (err) {
        console.error(`[recipes] Hauptzutaten fuer ${recipeId} fehlgeschlagen:`, err);
      }
      try {
        if (!(await allowAiEnrichment(familyId, `Profil fuer ${recipeId}`))) return;
        const current = await prisma.recipe.findUnique({
          where: { id: recipeId },
          select: { mainIngredients: true, cuisineManual: true, tags: { select: { tag: { select: { name: true } } } } },
        });
        if (mainIngredients === null) mainIngredients = current?.mainIngredients ?? [];
        const tags = current?.tags.map((t) => t.tag.name) ?? [];
        const profile = await profileRecipe(title, ingredientNames, mainIngredients, tags);
        if (!profile) {
          console.warn(`[recipes] Kein Profil fuer ${recipeId} — altes Urteil bleibt stehen`);
          return;
        }
        if (!(await isCurrent(recipeId, ingredientNames, title))) return;
        // Nur, was das Modell brauchbar beantwortet hat: ein verworfenes Feld
        // überschreibt kein altes Urteil.
        await prisma.recipe.update({
          where: { id: recipeId },
          data: {
            // Eine von Hand gesetzte Küche bleibt, auch "keine" (#157).
            ...(profile.cuisine !== null && !current?.cuisineManual && { cuisine: profile.cuisine }),
            ...(profile.diet !== null && { diet: profile.diet }),
            ...(profile.seasonMonths.length > 0 && { seasonMonths: profile.seasonMonths }),
          },
        });
      } catch (err) {
        console.error(`[recipes] Profil fuer ${recipeId} fehlgeschlagen:`, err);
      }
    });
  } catch (err) {
    // `after()` wirft ausserhalb eines Request-Scopes, in den Tests ist das normal.
    if (process.env.NODE_ENV !== "test") {
      console.error(`[recipes] Hauptzutaten fuer ${recipeId} nicht eingeplant:`, err);
    }
  }
}

/**
 * Zuordnung "Schritt -> Zutaten" für die Koch-Ansicht im Hintergrund berechnen
 * (#221). Wie Nährwerte und Hauptzutaten: Das Rezept steht auch ohne sie. Bei
 * Fehlschlag, leerer Antwort oder ohne API-Schlüssel bleibt das Feld, wie es
 * ist; eine veraltete Zuordnung erkennt die Ansicht am Fingerabdruck und nimmt
 * dann den Namensvergleich. Gelesen wird das Rezept frisch aus der Datenbank,
 * damit Schritte, Zutaten und Komponenten so sind, wie die Ansicht sie sieht.
 */
async function refreshStepIngredients(recipeId: string, familyId: string): Promise<void> {
  try {
    const load = () =>
      prisma.recipe.findUnique({
        where: { id: recipeId },
        select: {
          title: true,
          instructions: true,
          components: true,
          stepIngredients: true,
          ingredients: {
            select: { amount: true, unit: true, ingredient: { select: { name: true } } },
            orderBy: INGREDIENT_ORDER,
          },
        },
      });
    const recipe = await load();
    if (!recipe) return;
    const input = recipe as unknown as CookRecipeInput & { title: string };
    // Passt die vorhandene Zuordnung noch (z. B. nur eine Menge wurde geändert),
    // oder gibt es nichts zuzuordnen, kostet das weder Modellaufruf noch Budget.
    if (hasCurrentAssignment(recipe.stepIngredients, buildCookView(input))) return;
    if (!(await allowAiEnrichment(familyId, `Schritt-Zutaten fuer ${recipeId}`))) return;
    const stored = await computeStepIngredients(input);
    if (!stored) {
      console.warn(`[recipes] Keine Schritt-Zutaten fuer ${recipeId} — Namensvergleich bleibt`);
      return;
    }
    // Hat sich das Rezept während des Modellaufrufs geändert, ist das
    // Ergebnis schon veraltet; der Lauf der neueren Änderung schreibt.
    const again = await load();
    if (!again) return;
    const view = buildCookView(again as unknown as CookRecipeInput);
    const fresh = view.tabs.every((tab, i) => {
      const entry = stored.tabs[i];
      return !entry || entry.hash === tabFingerprint(assignTabOf(tab));
    });
    if (!fresh) return;
    await prisma.recipe.update({ where: { id: recipeId }, data: { stepIngredients: stored } });
  } catch (err) {
    console.error(`[recipes] Schritt-Zutaten fuer ${recipeId} fehlgeschlagen:`, err);
  }
}

function scheduleStepIngredients(recipeId: string, familyId: string): void {
  try {
    after(() => refreshStepIngredients(recipeId, familyId));
  } catch (err) {
    // `after()` wirft ausserhalb eines Request-Scopes, in den Tests ist das normal.
    if (process.env.NODE_ENV !== "test") {
      console.error(`[recipes] Schritt-Zutaten fuer ${recipeId} nicht eingeplant:`, err);
    }
  }
}

type ContentIngredient = { name: string; amount: number; unit: string };
type ContentSnapshot = { ingredients: ContentIngredient[]; instructions: string[] };

/** Gleiche Zutaten (Name, Menge, Einheit, Reihenfolge) und gleiche Schritte? Mengen kommen als Decimal. */
function sameContent(a: ContentSnapshot, b: ContentSnapshot): boolean {
  if (a.instructions.length !== b.instructions.length) return false;
  if (a.instructions.some((step, i) => step !== b.instructions[i])) return false;
  if (a.ingredients.length !== b.ingredients.length) return false;
  return a.ingredients.every((x, i) => {
    const y = b.ingredients[i];
    return x.name === y.name && x.unit === y.unit && Math.abs(x.amount - y.amount) < 1e-9;
  });
}

/**
 * Old menu imports kept just the first course in the flat `instructions` (#419).
 * Returns the steps of the other courses if the stored recipe has exactly that
 * shape: several components, the flat list holds steps of the first one and none
 * of the others (steps the first course has as well do not count, and at least
 * one step of the others has to be their own). Stale or
 * reworded components do not match, so nothing old comes back through them.
 * `flat` is the stored list, `sent` the new one: a step the caller has newly
 * added is not appended again.
 */
function oldMenuSteps(components: Prisma.JsonValue, flat: string[], sent: string[]): string[] {
  if (!Array.isArray(components) || components.length < 2) return [];
  const [first, ...others] = (components as { instructions?: string[] }[]).map((c) =>
    (c.instructions ?? []).map((s) => s.trim()).filter(Boolean)
  );
  const stored = flat.map((s) => s.trim());
  const rest = others.flat();
  if (!first.some((s) => stored.includes(s))) return [];
  // Without a step of their own, "none of the others" would hold for any list.
  const own = rest.filter((s) => !first.includes(s));
  if (own.length === 0 || own.some((s) => stored.includes(s))) return [];

  const added = sent.map((s) => s.trim());
  for (const step of stored) {
    const at = added.indexOf(step);
    if (at !== -1) added.splice(at, 1);
  }
  return rest.filter((step) => {
    const at = added.indexOf(step);
    if (at === -1) return true;
    added.splice(at, 1);
    return false;
  });
}

/**
 * Komponenten nach einer Änderung von Zutaten oder Schritten im Hintergrund
 * neu zerlegen (#379). `updateRecipe` hat `components` schon auf NULL gesetzt;
 * die Seite zeigt bis dahin die flache Liste. Das Budget gilt wie beim Anlegen,
 * die Heuristik prüft der Aufrufer. Geschrieben wird nur, wenn
 * Zutaten und Schritte noch dem Stand entsprechen, für den berechnet wurde,
 * und niemand inzwischen Komponenten gesetzt hat. Die Schritt-Zutaten hängen
 * an den Komponenten und laufen deshalb erst danach.
 */
function scheduleComponents(
  recipeId: string,
  familyId: string,
  title: string,
  snapshot: ContentSnapshot
): void {
  try {
    after(async () => {
      try {
        const components = await classifyComponents(familyId, title, snapshot.ingredients, snapshot.instructions);
        // The cook view shows only the steps of the components once two of them
        // have some, so a split that leaves a step out is not stored (#419).
        const placed = new Set(components?.flatMap((c) => c.instructions));
        const complete = placed.size === 0 || snapshot.instructions.every((s) => placed.has(s));
        if (components && components.length > 0 && complete) {
          await prisma.$transaction(async (tx) => {
            const r = await tx.recipe.findUnique({
              where: { id: recipeId },
              select: {
                instructions: true,
                components: true,
                ingredients: {
                  select: { amount: true, unit: true, ingredient: { select: { name: true } } },
                  orderBy: INGREDIENT_ORDER,
                },
              },
            });
            if (!r || r.components !== null) return;
            const now: ContentSnapshot = {
              instructions: r.instructions as string[],
              ingredients: r.ingredients.map((i) => ({ name: i.ingredient.name, amount: Number(i.amount), unit: i.unit as string })),
            };
            if (!sameContent(snapshot, now)) return;
            await tx.recipe.update({ where: { id: recipeId }, data: { components } });
          });
        }
      } catch (err) {
        console.error(`[recipes] Komponenten fuer ${recipeId} fehlgeschlagen:`, err);
      }
      await refreshStepIngredients(recipeId, familyId);
    });
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.error(`[recipes] Komponenten fuer ${recipeId} nicht eingeplant:`, err);
    }
  }
}

/**
 * Tags anlegen und ihre IDs holen.
 *
 * Batch-Upsert: `createMany(skipDuplicates)` + `findMany` sind zwei Queries
 * statt N — und laufen bewusst ausserhalb einer Transaktion, sonst läuft
 * die gegen die entfernte DB in den Timeout.
 */
async function upsertTags(tags: string[]): Promise<{ tagId: string }[]> {
  // `proteinreich` ist abgeleitet (isProteinRich) und nie Sache des Clients (#208).
  const names = tags.map((t) => t.trim().toLowerCase()).filter((n) => n !== PROTEINREICH_TAG);
  if (names.length === 0) return [];
  await prisma.tag.createMany({ data: names.map((name) => ({ name })), skipDuplicates: true });
  const rows = await prisma.tag.findMany({ where: { name: { in: names } }, select: { id: true } });
  return rows.map((t) => ({ tagId: t.id }));
}

type IngredientInput = CreateRecipeInput["ingredients"];

/** Zutaten anlegen und zu Recipe-Ingredient-Datensätzen auflösen. */
async function upsertIngredients(ingredients: IngredientInput) {
  await prisma.ingredient.createMany({
    data: ingredients.map((i) => ({ name: i.name, category: i.category })),
    skipDuplicates: true,
  });
  const rows = await prisma.ingredient.findMany({
    where: { name: { in: ingredients.map((i) => i.name) } },
    select: { id: true, name: true },
  });
  const idByName = new Map(rows.map((r) => [r.name, r.id]));
  return ingredients.map((i, index) => ({
    position: index,
    amount: i.amount,
    unit: i.unit,
    ingredientId: idByName.get(i.name)!,
  }));
}

/**
 * Mehrteilige Gerichte automatisch in Komponenten zerlegen — nur wenn der
 * Aufrufer keine mitgeschickt hat. Ob es sich lohnt, prüft er vorher
 * (`shouldClassifyComponents`). Kostet einen KI-Aufruf, deshalb opt-in.
 */
async function classifyComponents(
  familyId: string,
  title: string,
  ingredients: { name: string; amount?: number; unit?: string }[],
  instructions: string[]
): Promise<CreateRecipeInput["components"]> {
  if (!(await allowAiEnrichment(familyId, `Komponenten fuer "${title}"`))) return undefined;

  const classified = await classifyRecipeComponents({
    title,
    ingredients: ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
    instructions,
  });
  if (!classified) return undefined;
  const { guessComponentEmoji } = await import("@/lib/component-emoji");
  return classified.map((c) => ({ ...c, emoji: guessComponentEmoji(c.name) }));
}

export type CreateOptions = {
  /** Komponenten per KI erraten, wenn der Aufrufer keine mitschickt. */
  autoClassifyComponents?: boolean;
};

export type UpdateOptions = {
  /**
   * Nährwerte vor der Antwort berechnen, statt im Hintergrund.
   *
   * Nur der Browser-Pfad braucht das: dort erscheinen sie unmittelbar nach
   * dem Speichern in der Ansicht. Telefon und MCP warten nicht darauf.
   */
  awaitNutrition?: boolean;
};

/**
 * Rezept anlegen.
 *
 * Bewusst ohne verschachtelte Writes für die Zutaten: `createMany` ist ein
 * einzelnes Statement und braucht keine implizite Transaktion, die gegen
 * eine entfernte DB in den Timeout laufen könnte.
 */
export async function createRecipe(
  input: CreateRecipeInput,
  actor: Actor,
  options: CreateOptions = {}
): Promise<RecipeWithRelations> {
  const { tags, ingredients, components: clientComponents, ...recipeData } = input;

  const classify =
    options.autoClassifyComponents &&
    clientComponents === undefined &&
    shouldClassifyComponents(recipeData.title, ingredients.length);
  const components = classify
    ? await classifyComponents(actor.familyId, recipeData.title, ingredients, recipeData.instructions as string[])
    : clientComponents;

  const tagRecords = await upsertTags(tags);
  const ingredientRecords = await upsertIngredients(ingredients);

  const recipe = await prisma.recipe.create({
    data: {
      ...recipeData,
      instructions: recipeData.instructions as string[],
      components: components ?? undefined,
      createdById: actor.userId,
      familyId: actor.familyId,
      tags: { create: tagRecords },
    },
  });
  await prisma.recipeIngredient.createMany({
    data: ingredientRecords.map((r) => ({ ...r, recipeId: recipe.id })),
  });

  scheduleNutrition(recipe.id, actor.familyId);
  scheduleMainIngredients(
    recipe.id,
    actor.familyId,
    recipe.title,
    ingredients.map((i) => i.name)
  );
  scheduleStepIngredients(recipe.id, actor.familyId);

  return (await prisma.recipe.findUnique({
    where: { id: recipe.id },
    include: RECIPE_INCLUDE,
  }))!;
}

/**
 * Rezept ändern — nur die Felder, die der Aufrufer wirklich geschickt hat.
 *
 * `updateRecipeSchema` erbt Vorgabewerte von `createRecipeSchema` (tags: [],
 * source: "manual", language: "de"). Würde man `parsed.data` direkt
 * schreiben, setzte ein Update mit nur `{ servings: 6 }` stillschweigend die
 * Tags zurück und überschriebe die Quelle. `sentKeys` sind deshalb die
 * Schlüssel aus dem Rohkörper des Aufrufers, nicht aus dem geparsten Objekt.
 */
export async function updateRecipe(
  id: string,
  patch: UpdateRecipeInput,
  sentKeys: Iterable<string>,
  actor: Actor,
  options: UpdateOptions = {}
): Promise<RecipeWithRelations | null> {
  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: actor.familyId },
    select: {
      id: true,
      title: true,
      instructions: true,
      components: true,
      ingredients: {
        select: { amount: true, unit: true, ingredient: { select: { name: true } } },
        orderBy: INGREDIENT_ORDER,
      },
    },
  });
  if (!existing) return null;

  const sent = new Set(sentKeys);
  const onlySent = Object.fromEntries(
    Object.entries(patch).filter(([k]) => sent.has(k))
  ) as Partial<UpdateRecipeInput>;

  const { tags, ingredients, components, ...recipeData } = onlySent;

  // Haben sich Zutaten oder Schritte wirklich geändert und schickt der
  // Aufrufer keine Komponenten mit, sind die gespeicherten veraltet (#379):
  // gleich in der Transaktion leeren und danach neu zerlegen. Unverändertes
  // Speichern (neuer Titel, andere Tags) lässt sie stehen.
  const stored: ContentSnapshot = {
    instructions: existing.instructions as string[],
    ingredients: existing.ingredients.map((i) => ({
      // Alte Zeilen können Leerraum am Rand haben, das Schema trimmt das
      // Gesendete (#401): ohne trim gälte jedes Speichern als geändert.
      name: i.ingredient.name.trim(),
      amount: Number(i.amount),
      unit: i.unit as string,
    })),
  };
  const sentContent: ContentSnapshot = {
    instructions: (recipeData.instructions as string[] | undefined) ?? stored.instructions,
    ingredients: ingredients ?? stored.ingredients,
  };
  const contentChanged = components === undefined && !sameContent(stored, sentContent);
  // Clearing the components of an old menu import must not lose its courses (#419).
  const rescued = contentChanged
    ? oldMenuSteps(existing.components, stored.instructions, sentContent.instructions)
    : [];
  const instructions = [...sentContent.instructions, ...rescued];
  // Over the limit nothing is cut off: the components stay and keep those steps.
  const staleComponents =
    contentChanged && (rescued.length === 0 || instructions.length <= RECIPE_LIMITS.instructionsMaxCount);

  // Lookup-Tabellen ausserhalb der Transaktion füllen — sonst läuft die
  // Transaktion gegen die entfernte DB in den Timeout.
  const newTagRecords = tags !== undefined ? await upsertTags(tags) : undefined;
  const newIngredientRecords =
    ingredients !== undefined ? await upsertIngredients(ingredients) : undefined;

  const recipe = await prisma.$transaction(async (tx) => {
    if (tags !== undefined) await tx.recipeTag.deleteMany({ where: { recipeId: id } });
    if (ingredients !== undefined) {
      await tx.recipeIngredient.deleteMany({ where: { recipeId: id } });
    }
    const updated = await tx.recipe.update({
      where: { id },
      data: {
        ...recipeData,
        // Von Hand gesetzte Küche (auch "keine"): Die KI beurteilt sie nicht mehr neu (#157).
        ...(recipeData.cuisine !== undefined && { cuisineManual: true }),
        ...(recipeData.instructions && { instructions: recipeData.instructions as string[] }),
        ...(components !== undefined && { components: components ?? undefined }),
        ...(staleComponents && { components: Prisma.DbNull }),
        ...(staleComponents && rescued.length > 0 && { instructions }),
        ...(newTagRecords && { tags: { create: newTagRecords } }),
        ...(newIngredientRecords && { ingredients: { create: newIngredientRecords } }),
      },
      include: RECIPE_INCLUDE,
    });
    // Die Tags wurden ersetzt: den abgeleiteten Tag aus den gespeicherten
    // Nährwerten neu setzen, ohne KI-Aufruf (#208).
    if (tags !== undefined) {
      const toNum = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      await syncProteinreichTag(id, toNum(updated.proteinPerServing), toNum(updated.caloriesPerServing), tx);
      // Antwort nach dem Abgleich lesen, sonst fehlt der neue Tag darin.
      return (await tx.recipe.findUnique({ where: { id }, include: RECIPE_INCLUDE }))!;
    }
    return updated;
  });

  // Neu beurteilen, wenn sich Zutaten oder Titel geändert haben (#169, #157).
  const titleChanged = recipeData.title !== undefined && recipeData.title !== existing.title;
  if (ingredients !== undefined || titleChanged) {
    scheduleMainIngredients(
      id,
      actor.familyId,
      recipe.title,
      recipe.ingredients.map((ri) => ri.ingredient.name),
      ingredients !== undefined
    );
  }

  // Die Koch-Ansicht hängt an Schritten, Zutaten und Komponenten. Soll neu
  // zerlegt werden, laufen die Schritt-Zutaten erst nach den Komponenten.
  // A recipe that had tabs is split again whatever its title says (#419).
  const hadTabs = Array.isArray(existing.components) && existing.components.length > 1;
  const reclassify =
    staleComponents && (hadTabs || shouldClassifyComponents(recipe.title, recipe.ingredients.length));
  if (reclassify) {
    // Vergleichsstand ist, was nach dem Update in der Datenbank steht (Decimal,
    // Namen, Reihenfolge), nicht, was gesendet wurde.
    scheduleComponents(id, actor.familyId, recipe.title, {
      instructions: recipe.instructions as string[],
      ingredients: recipe.ingredients.map((ri) => ({
        name: ri.ingredient.name,
        amount: Number(ri.amount),
        unit: ri.unit as string,
      })),
    });
  } else if (
    ingredients !== undefined ||
    components !== undefined ||
    recipeData.instructions !== undefined
  ) {
    scheduleStepIngredients(id, actor.familyId);
  }

  // Nur nachrechnen, wenn sich an der Grundlage etwas geändert hat.
  if (ingredients !== undefined || recipeData.servings !== undefined) {
    if (options.awaitNutrition) {
      // Der Browser zeigt die Nährwerte direkt nach dem Speichern an, also
      // müssen sie in dieser Antwort schon stehen. Am Telefon und über MCP
      // wartet dagegen jemand — dort laufen sie im Hintergrund.
      try {
        if (await writeNutrition(id, actor.familyId)) {
          return (await prisma.recipe.findUnique({ where: { id }, include: RECIPE_INCLUDE }))!;
        }
      } catch (err) {
        // Das Rezept ist schon gespeichert: ein Fehler hier darf das PUT nicht kippen.
        console.error(`[recipes] Naehrwerte fuer ${id} fehlgeschlagen:`, err);
      }
    } else {
      scheduleNutrition(id, actor.familyId);
    }
  }

  return recipe;
}

/** Ein Rezept der eigenen Familie lesen. Fremde Rezepte sind nicht sichtbar. */
export async function getRecipe(id: string, actor: Actor): Promise<RecipeWithRelations | null> {
  return prisma.recipe.findFirst({
    where: { id, familyId: actor.familyId },
    include: RECIPE_INCLUDE,
  });
}

export type DeleteResult =
  | { ok: true }
  | { ok: false; reason: "not_found" }
  | {
      ok: false;
      reason: "planned";
      /** Wann das Rezept noch eingeplant ist — damit der Aufrufer nachfragen kann. */
      mealPlans: { date: Date; mealType: string }[];
    };

/**
 * Rezept löschen — zweistufig.
 *
 * Am Recipe hängen fünf Cascades, darunter `MealPlan`. Ein unbedachtes
 * Löschen reisst deshalb ein Loch in den Wochenplan und damit in die daraus
 * erzeugte Einkaufsliste. Ohne `confirm` wird ein Rezept, das ab heute noch
 * eingeplant ist, nicht gelöscht, sondern mit seinen Terminen gemeldet.
 */
export async function deleteRecipe(
  id: string,
  actor: Actor,
  options: { confirm?: boolean } = {}
): Promise<DeleteResult> {
  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: actor.familyId },
    select: { id: true },
  });
  if (!existing) return { ok: false, reason: "not_found" };

  if (!options.confirm) {
    const heute = new Date();
    heute.setHours(0, 0, 0, 0);
    const mealPlans = await prisma.mealPlan.findMany({
      where: { recipeId: id, familyId: actor.familyId, date: { gte: heute } },
      select: { date: true, mealType: true },
      orderBy: { date: "asc" },
    });
    if (mealPlans.length > 0) {
      return { ok: false, reason: "planned", mealPlans };
    }
  }

  await prisma.recipe.delete({ where: { id } });
  return { ok: true };
}

/** Ab dieser Ähnlichkeit (0 bis 1) gilt ein Rezept als Treffer der Tippfehler-Suche, an echten Titeln eingestellt (#158). */
export const FUZZY_MIN_SCORE = 0.45;
/** Kürzere Suchbegriffe tragen zu wenige Trigramme für eine sinnvolle Ähnlichkeit. */
const FUZZY_MIN_QUERY_LENGTH = 4;

/**
 * Tippfehler-tolerante Suche (#158) über Titel und Hauptzutaten mit pg_trgm.
 * Liefert Rezept-IDs, die besten zuerst. `similarity` fängt umgestellte Wörter
 * ("Kürbisauflauf" / "Auflauf mit Kürbis"), `strict_word_similarity` Tippfehler
 * in einem ganzen Wort. Bewusst nicht über die rohen Zutatenzeilen und nicht mit
 * `word_similarity`: Sonst findet "Salat" fast alles über "Salz" und "Kuchen"
 * jedes Hähnchen (an den echten Rezepten gemessen).
 */
export async function fuzzyRecipeIds(query: string, familyId: string, limit: number = 20): Promise<string[]> {
  // Mit Synonym ("Huhn" sucht auch "Hähnchen", #172). Die Liste wird einzeln
  // gesucht und zusammengeführt, die beste Ähnlichkeit je Rezept entscheidet.
  const terms = expandSearchTerms(query).filter((t) => Array.from(t).length >= FUZZY_MIN_QUERY_LENGTH);
  if (terms.length === 0) return [];
  const results = await Promise.all(terms.map((q) => scoreRecipes(q, familyId, limit)));
  const best = new Map<string, number>();
  for (const row of results.flat()) best.set(row.id, Math.max(best.get(row.id) ?? 0, row.score));
  return [...best.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);
}

function scoreRecipes(q: string, familyId: string, limit: number) {
  return prisma.$queryRaw<{ id: string; score: number }[]>`
    SELECT id, score FROM (
      SELECT r.id, GREATEST(
        similarity(${q}, r.title),
        strict_word_similarity(${q}, r.title),
        strict_word_similarity(${q}, array_to_string(r."mainIngredients", ' '))
      ) AS score
      FROM "Recipe" r
      WHERE r."familyId" = ${familyId}
    ) scored
    WHERE score >= ${FUZZY_MIN_SCORE}
    ORDER BY score DESC
    LIMIT ${limit}`;
}

/** Ähnliche Rezepte zu einem Rezept der Familie (#158). null, wenn es das Rezept nicht gibt. */
export async function findSimilarRecipes(id: string, familyId: string): Promise<SimilarRecipe[] | null> {
  const rows = await prisma.recipe.findMany({
    where: { familyId },
    select: { id: true, title: true, mainIngredients: true },
  });
  const target = rows.find((r) => r.id === id);
  return target ? rankSimilarRecipes(target, rows) : null;
}

/**
 * Rezepte suchen — über Titel, Beschreibung, Zutaten und Tags, dahinter die
 * Tippfehler-Treffer (#158).
 *
 * Die Browser-Suche (`GET /api/recipes?search=`) matcht wörtlich nur Titel und
 * Beschreibung. „Was kann ich mit Auberginen machen" fände damit nichts,
 * deshalb hier zusätzlich über Zutatennamen und Tags.
 */
export async function searchRecipes(
  query: string,
  actor: Actor,
  options: { limit?: number } = {}
): Promise<RecipeWithRelations[]> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const q = query.trim();

  const exact = await prisma.recipe.findMany({
    where: {
      familyId: actor.familyId,
      ...(q && {
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
          { ingredients: { some: { ingredient: { name: { contains: q, mode: "insensitive" } } } } },
          { tags: { some: { tag: { name: { contains: q, mode: "insensitive" } } } } },
        ],
      }),
    },
    include: RECIPE_INCLUDE,
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
  if (!q || exact.length >= limit) return exact;

  const known = new Set(exact.map((r) => r.id));
  const fuzzyIds = (await fuzzyRecipeIds(q, actor.familyId, limit))
    .filter((id) => !known.has(id))
    .slice(0, limit - exact.length);
  if (fuzzyIds.length === 0) return exact;
  const fuzzy = await prisma.recipe.findMany({
    where: { id: { in: fuzzyIds } },
    include: RECIPE_INCLUDE,
  });
  const rank = new Map(fuzzyIds.map((id, i) => [id, i]));
  return [...exact, ...fuzzy.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)];
}

/** Zuletzt geänderte Rezepte — damit „das von gestern" ohne Suchbegriff auffindbar ist. */
export async function listRecentRecipes(
  actor: Actor,
  options: { limit?: number } = {}
): Promise<RecipeWithRelations[]> {
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 100);
  return prisma.recipe.findMany({
    where: { familyId: actor.familyId },
    include: RECIPE_INCLUDE,
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
}

/**
 * Ein Rezept gleichen Titels in derselben Familie finden.
 *
 * Ein Retry oder ein zweites Gespräch über dasselbe Essen ist der Normalfall,
 * nicht die Ausnahme — deshalb soll `create_recipe` darauf hinweisen können,
 * statt stumm einen Zwilling anzulegen.
 */
export async function findByTitle(
  title: string,
  actor: Actor
): Promise<RecipeWithRelations | null> {
  return prisma.recipe.findFirst({
    where: { familyId: actor.familyId, title: { equals: title.trim(), mode: "insensitive" } },
    include: RECIPE_INCLUDE,
  });
}
