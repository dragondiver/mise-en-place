/**
 * Kochbuch am Küchen-Display (#349): welche Filter die Rezeptauswahl anbietet und wie die
 * Adresse sie nennt. Reine Logik ohne Prisma, damit Seite und Route dieselbe Liste benutzen.
 */
import { CUISINES, type Cuisine } from "@/lib/cuisines";
import type { KochbuchFilter } from "@/lib/kochbuch-gruppen";

/** Die drei Filter am Display, in der Reihenfolge der Knöpfe. */
export const KD_KOCHBUCH_FILTERS = ["vegetarian", "vegan", "inSeason"] as const satisfies readonly KochbuchFilter[];
export type KdKochbuchFilter = (typeof KD_KOCHBUCH_FILTERS)[number];

export type KdKochbuchAuswahl = { filters: KdKochbuchFilter[]; cuisine: Cuisine | null };

/**
 * Liest `filter` (kommagetrennt) und `kueche` aus der Adresse. Ein unbekannter Filter oder
 * eine unbekannte Küche ist ein Fehler (null), nicht stillschweigend "alles".
 */
export function parseKochbuchAuswahl(filter: string | null | undefined, kueche: string | null | undefined): KdKochbuchAuswahl | null {
  const filters: KdKochbuchFilter[] = [];
  for (const part of (filter ?? "").split(",").map((p) => p.trim()).filter(Boolean)) {
    const known = KD_KOCHBUCH_FILTERS.find((f) => f === part);
    if (!known) return null;
    if (!filters.includes(known)) filters.push(known);
  }
  const name = (kueche ?? "").trim();
  if (!name) return { filters, cuisine: null };
  const cuisine = CUISINES.find((c) => c === name);
  return cuisine ? { filters, cuisine } : null;
}
