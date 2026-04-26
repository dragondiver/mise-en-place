import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: (process.env.DATABASE_PUBLIC_URL ?? process.env.DATABASE_URL)! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const allTags = await prisma.tag.findMany();
  const groups = new Map<string, typeof allTags>();

  for (const tag of allTags) {
    const key = tag.name.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(tag);
  }

  let mergedCount = 0;

  for (const [key, group] of groups) {
    if (group.length <= 1) continue;

    const canonical =
      group.find((t) => t.name === t.name.toLowerCase()) ??
      group.sort((a, b) => a.name.localeCompare(b.name))[0];
    const duplicates = group.filter((t) => t.id !== canonical.id);

    for (const dup of duplicates) {
      const links = await prisma.recipeTag.findMany({ where: { tagId: dup.id } });

      for (const link of links) {
        const exists = await prisma.recipeTag.findUnique({
          where: { recipeId_tagId: { recipeId: link.recipeId, tagId: canonical.id } },
        });
        if (!exists) {
          await prisma.recipeTag.create({
            data: { recipeId: link.recipeId, tagId: canonical.id },
          });
        }
        await prisma.recipeTag.delete({
          where: { recipeId_tagId: { recipeId: link.recipeId, tagId: dup.id } },
        });
      }

      await prisma.tag.delete({ where: { id: dup.id } });
      console.log(`Merged "${dup.name}" → "${canonical.name}" (key: "${key}")`);
      mergedCount++;
    }
  }

  console.log(`\nDone. ${mergedCount} duplicate tag(s) removed.`);
}

main().finally(() => prisma.$disconnect());
