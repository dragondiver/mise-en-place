/**
 * "Heute" fürs Küchen-Display: der Kalendertag in Europe/Berlin, nicht in UTC.
 * Der Server (und CI) läuft in UTC; zwischen 0 und 1 Uhr (Sommer: 2 Uhr)
 * deutscher Zeit wäre UTC-Datum noch der Vortag.
 */
import { MEAL_TYPES, type MealType } from "@/lib/meal-types";

export const KD_TIME_ZONE = "Europe/Berlin";

/** Kalendertag in Berlin als "YYYY-MM-DD". */
export function berlinDateString(now: Date = new Date()): string {
  // "en-CA" formatiert als YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: KD_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Mahlzeiten in der Reihenfolge des Tages (Frühstück, Mittag, Abend, Snack). */
export function sortByMealType<T extends { mealType: MealType }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => MEAL_TYPES.indexOf(a.mealType) - MEAL_TYPES.indexOf(b.mealType));
}

/** Ist "heute" seit dem letzten Laden ein anderer Berliner Kalendertag geworden? */
export function dayChangedSince(loadedDate: string | null, now: Date = new Date()): boolean {
  return loadedDate !== null && loadedDate !== berlinDateString(now);
}
