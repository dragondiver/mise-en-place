import type { Prisma } from "@prisma/client";
import { isProteinRich } from "@/lib/protein-rich";

/** Abgeleiteter Tag: kommt nie vom Client, sondern aus den Nährwerten (#208). */
export const PROTEINREICH_TAG = "proteinreich";

/**
 * Setzt oder entfernt den Tag `proteinreich` nach derselben Regel wie der
 * Kochbuch-Filter (`isProteinRich`, #208). Unbekannt (kein Eiweiß- oder
 * Kalorienwert) trägt den Tag nicht.
 */
export async function syncProteinreichTag(
  recipeId: string,
  proteinPerServing: number | null,
  caloriesPerServing: number | null,
  tx: Prisma.TransactionClient
): Promise<void> {
  const tag = await tx.tag.upsert({
    where: { name: PROTEINREICH_TAG },
    update: {},
    create: { name: PROTEINREICH_TAG },
  });

  if (isProteinRich(proteinPerServing, caloriesPerServing) === true) {
    await tx.recipeTag.upsert({
      where: { recipeId_tagId: { recipeId, tagId: tag.id } },
      update: {},
      create: { recipeId, tagId: tag.id },
    });
  } else {
    await tx.recipeTag.deleteMany({
      where: { recipeId, tagId: tag.id },
    });
  }
}
