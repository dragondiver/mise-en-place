import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12, "Passwort muss mindestens 12 Zeichen haben"),
});

export const registerSchema = loginSchema.extend({
  name: z.string().min(1).max(100),
  familyName: z.string().min(1).max(100),
});

const UNIT_ALIASES: Record<string, string> = {
  stück: "stueck", stueck: "stueck", piece: "stueck", pieces: "stueck",
  tablespoon: "el", tablespoons: "el", tbsp: "el",
  teaspoon: "tl", teaspoons: "tl", tsp: "tl",
  pinch: "prise", bunch: "bund", can: "dose", package: "packung", pack: "packung",
};

const unitEnum = z.enum(["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"]);

export const recipeIngredientSchema = z.object({
  name: z.string().min(1),
  category: z.string().default("sonstiges"),
  amount: z.number().nonnegative().default(1),
  unit: z.string().transform((v) => {
    const normalized = v.toLowerCase().trim();
    return UNIT_ALIASES[normalized] ?? normalized;
  }).pipe(unitEnum),
});

export const createRecipeSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().optional(),
  servings: z.number().min(1).max(100).transform(Math.round).default(4),
  prepTime: z.number().nonnegative().transform(Math.round).optional(),
  cookTime: z.number().nonnegative().transform(Math.round).optional(),
  instructions: z.array(z.string().min(1)),
  tags: z.array(z.string().min(1)).default([]),
  ingredients: z.array(recipeIngredientSchema).min(1),
  imageUrl: z.string().url().optional(),
  source: z.enum(["manual", "ai_generated", "scanned"]).default("manual"),
  language: z.enum(["de", "en"]).default("de"),
});

export const updateRecipeSchema = createRecipeSchema.partial();

export const createMealPlanSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !isNaN(Date.parse(s)), "Invalid date"),
  mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  recipeId: z.string().uuid(),
  servings: z.number().int().min(1).max(100).default(4),
});

export const createPantryItemSchema = z.object({
  ingredientName: z.string().min(1).max(200),
  category: z.string().max(100).default("sonstiges"),
  amount: z.number().positive().max(100000).optional(),
  unit: z.enum(["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"]).optional(),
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
