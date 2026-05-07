import type { Prisma } from "@prisma/client";

const PROTEINREICH_TAG = "proteinreich";
const PROTEIN_THRESHOLD = 25;

export async function syncProteinreichTag(
  recipeId: string,
  proteinPerServing: number | null,
  tx: Prisma.TransactionClient
): Promise<void> {
  const tag = await tx.tag.upsert({
    where: { name: PROTEINREICH_TAG },
    update: {},
    create: { name: PROTEINREICH_TAG },
  });

  if (proteinPerServing !== null && proteinPerServing > PROTEIN_THRESHOLD) {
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
