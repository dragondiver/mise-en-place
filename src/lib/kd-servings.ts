/**
 * Portionen umrechnen fürs Küchen-Display (/kd). Reine Funktionen, kein React.
 *
 * Vorbild ist die Rechnung der Rezeptseite (Menge × Portionen / Rezeptportionen).
 * Neu ist nur, was dort fehlt: Mengen ohne Zahl und die Einheit "Prise" bleiben,
 * wie sie sind, und ein unbrauchbarer Faktor ändert nichts.
 */

import { formatAmount } from "@/lib/format-amount";

export const KD_SERVINGS_MIN = 1;
export const KD_SERVINGS_MAX = 12;

/** Einheiten, die man nicht sinnvoll umrechnet: halbe Prisen gibt es nicht. */
const UNSCALED_UNITS = new Set(["prise"]);

/**
 * Startwert der Portionen: ganze Zahl, mindestens 1, nach oben nicht begrenzt
 * (ein Rezept mit 16 Portionen öffnet mit 16). Unbrauchbares wird null.
 */
export function initialServings(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(KD_SERVINGS_MIN, Math.round(value));
}

/** Obergrenze des Plus-Knopfs: 12, bei einem größeren Startwert dieser Wert. */
export function maxServings(start: number): number {
  return Math.max(KD_SERVINGS_MAX, start);
}

/**
 * Ganze, positive Zahl aus einem Query-Parameter ("4"); alles andere ist null.
 * `max` ist die Obergrenze, die der Aufrufer gelten lässt.
 */
export function parseServingsParam(raw: string | string[] | null | undefined, max = 100): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value == null || !/^\d{1,3}$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= 1 && n <= max ? n : null;
}

/**
 * Menge für andere Portionen. Gibt `amount` unverändert zurück, wenn es keine
 * Zahl ist (null, undefined, NaN), wenn die Einheit nicht umgerechnet wird
 * ("prise") oder wenn der Faktor nicht brauchbar ist.
 */
export function scaleAmount(
  amount: number | null | undefined,
  unit: string | null | undefined,
  recipeServings: number,
  servings: number
): number | null {
  if (amount == null || !Number.isFinite(amount)) return null;
  if (unit && UNSCALED_UNITS.has(unit.trim().toLowerCase())) return amount;
  if (!Number.isFinite(recipeServings) || recipeServings <= 0) return amount;
  if (!Number.isFinite(servings) || servings <= 0) return amount;
  return (amount * servings) / recipeServings;
}

/** Menge als Text; leer, wenn es keine gibt. Format wie in cook-view. */
export function formatQuantity(value: number | null | undefined, locale: string): string {
  if (value == null || !Number.isFinite(value)) return "";
  return formatAmount(value, locale);
}
