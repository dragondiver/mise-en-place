import { z } from "zod";
import { UNITS, toUnit } from "./units";
import { DEFAULT_CATEGORY, INGREDIENT_CATEGORIES } from "./categories";
import { MEAL_TYPES } from "./meal-types";
import { CUISINES } from "./cuisines";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12, "Passwort muss mindestens 12 Zeichen haben"),
});

export const registerSchema = loginSchema.extend({
  name: z.string().min(1).max(100),
  familyName: z.string().min(1).max(100),
});

/**
 * Obergrenzen fuer Freitext-Felder und Listen eines Rezepts (#92).
 *
 * Gelten fuer Web-API, Agent-Pfad und MCP-Tools gemeinsam, weil alle drei
 * ueber createRecipeSchema/updateRecipeSchema validieren. Zu lange Eingaben
 * werden abgelehnt (400), nicht gekuerzt. Die Werte liegen deutlich ueber dem,
 * was die gespeicherten Rezepte heute brauchen (Messung im Issue #92).
 */
export const RECIPE_LIMITS = {
  titleMax: 200,
  descriptionMax: 2000,
  sourceUrlMax: 2000,
  instructionsMaxCount: 100,
  instructionMaxLength: 5000,
  tagsMaxCount: 30,
  tagMaxLength: 50,
  ingredientsMaxCount: 100,
  ingredientNameMax: 300,
  componentsMaxCount: 20,
  // Gleich titleMax: "Als Menue importieren" uebernimmt Rezepttitel als
  // Komponentennamen, eine kleinere Grenze liesse solche Importe scheitern.
  componentNameMax: 200,
} as const;

const unitEnum = z.enum(UNITS);

/** Name einer Zutat, ohne Leerraum am Rand (`Ingredient.name` ist global eindeutig, #401). */
const ingredientName = z.string().trim().min(1).max(RECIPE_LIMITS.ingredientNameMax);

/**
 * Warengruppe an den Eingängen für Einkaufsliste (#397) und Rezepte (#406):
 * Unbekanntes oder Fehlendes wird zu `DEFAULT_CATEGORY`, nie zu einer Ablehnung.
 */
export const ingredientCategorySchema = z
  .enum(INGREDIENT_CATEGORIES)
  // `default` allein für das veröffentlichte Schema: ohne es meldet
  // `tools/list` das Feld als Pflicht.
  .default(DEFAULT_CATEGORY)
  .catch(DEFAULT_CATEGORY);

export const recipeIngredientSchema = z.object({
  name: ingredientName,
  // Typed as `string`: callers of `createRecipe` hand in stored categories.
  category: ingredientCategorySchema.transform((c): string => c),
  amount: z.number().nonnegative().default(1),
  unit: z.string().transform((v) => toUnit(v) ?? v.toLowerCase().trim()).pipe(unitEnum),
});

export const recipeComponentSchema = z.object({
  name: z.string().min(1).max(RECIPE_LIMITS.componentNameMax),
  emoji: z.string().optional(),
  ingredients: z.array(z.object({
    name: ingredientName,
    amount: z.number().optional(),
    unit: z.string().optional(),
  })).max(RECIPE_LIMITS.ingredientsMaxCount),
  instructions: z
    .array(z.string().max(RECIPE_LIMITS.instructionMaxLength))
    .max(RECIPE_LIMITS.instructionsMaxCount),
});

export const createRecipeSchema = z.object({
  title: z.string().min(1).max(RECIPE_LIMITS.titleMax),
  description: z.string().max(RECIPE_LIMITS.descriptionMax).optional(),
  servings: z.number().min(1).max(100).transform(Math.round).default(4),
  prepTime: z.number().nonnegative().transform(Math.round).optional(),
  cookTime: z.number().nonnegative().transform(Math.round).optional(),
  instructions: z
    .array(z.string().min(1).max(RECIPE_LIMITS.instructionMaxLength))
    .max(RECIPE_LIMITS.instructionsMaxCount),
  tags: z
    .array(z.string().trim().min(1).max(RECIPE_LIMITS.tagMaxLength))
    .max(RECIPE_LIMITS.tagsMaxCount)
    .default([]),
  ingredients: z
    .array(recipeIngredientSchema)
    .min(1)
    .max(RECIPE_LIMITS.ingredientsMaxCount),
  components: z.array(recipeComponentSchema).max(RECIPE_LIMITS.componentsMaxCount).optional(),
  imageUrl: z.string().url().optional(),
  sourceUrl: z.string().max(RECIPE_LIMITS.sourceUrlMax).optional(),
  source: z.enum(["manual", "ai_generated", "scanned", "imported"]).default("manual"),
  language: z.enum(["de", "en"]).default("de"),
});

export const updateRecipeSchema = createRecipeSchema.omit({ sourceUrl: true }).partial().extend({
  // On update, `null` clears the column; an omitted field stays as it is (#403).
  description: createRecipeSchema.shape.description.nullable(),
  prepTime: createRecipeSchema.shape.prepTime.nullable(),
  cookTime: createRecipeSchema.shape.cookTime.nullable(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
});

/**
 * Nur der Weg der Weboberfläche (`PUT /api/recipes/[id]`): Zusätzlich zum
 * gemeinsamen Schema darf die Küche gesetzt werden, `null` heißt "keine Küche"
 * (#157). `updateRecipeSchema` selbst bleibt unverändert, denn es gilt auch
 * für `/api/agent/*` und MCP; dort verwirft Zod das Feld und die KI-Urteile
 * bleiben allein beim Modell.
 * The same applies to `sourceUrl`: only the web UI may change it, `null`
 * clears it (#421).
 */
export const webUpdateRecipeSchema = updateRecipeSchema.extend({
  cuisine: z.enum(CUISINES).nullable().optional(),
  sourceUrl: createRecipeSchema.shape.sourceUrl.nullable(),
});

/** Obergrenze der Portionen im Kalender (Rezepte selbst erlauben bis 100). */
export const MEAL_SERVINGS_MAX = 20;

export const createMealPlanSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !isNaN(Date.parse(s)), "Invalid date"),
  mealType: z.enum(MEAL_TYPES),
  recipeId: z.string().uuid(),
  servings: z.number().int().min(1).max(MEAL_SERVINGS_MAX).optional(),
});

export const updateMealPlanSchema = z.object({
  id: z.string().uuid(),
  servings: z.number().int().min(1).max(MEAL_SERVINGS_MAX),
});

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const generateShoppingListSchema = z.object({
  name: z.string().min(1).max(200).default("Einkaufsliste"),
  startDate: z.string().regex(DATE_REGEX).refine((s) => !isNaN(Date.parse(s)), "Invalid date"),
  endDate: z.string().regex(DATE_REGEX).refine((s) => !isNaN(Date.parse(s)), "Invalid date"),
}).refine((data) => new Date(data.endDate) >= new Date(data.startDate), {
  message: "endDate must be >= startDate",
  path: ["endDate"],
});

export const checkItemSchema = z.object({
  itemId: z.string().uuid(),
  checked: z.boolean(),
});
