/**
 * The meal slots of the meal plan — the one list behind the Prisma enum
 * `MealType`, the validators and the calendar components. A new slot goes
 * here and into `enum MealType` (with a migration); the test in
 * __tests__/lib/meal-types.test.ts fails if the two drift apart.
 *
 * Client-safe: no server imports.
 */
export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;

export type MealType = (typeof MEAL_TYPES)[number];
