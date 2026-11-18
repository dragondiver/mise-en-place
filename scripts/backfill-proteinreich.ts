/**
 * Tag `proteinreich` nach der einen Definition neu setzen (#208).
 *
 *   npx tsx scripts/backfill-proteinreich.ts --dry-run   # zeigt, was geändert würde, schreibt nichts
 *   npx tsx scripts/backfill-proteinreich.ts             # setzt/entfernt den Tag
 *
 * Regel: `isProteinRich` (mind. 20 % der Energie aus Eiweiß), dieselbe Funktion
 * wie im Kochbuch-Filter. Rezepte ohne Eiweiß- oder Kalorienwert tragen den Tag
 * nicht. Kein KI-Aufruf, nur Datenbank. Ausgabe: eine Zeile je geändertem Rezept.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { isProteinRich } from "../src/lib/protein-rich";

const dryRun = process.argv.includes("--dry-run");

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const tag = dryRun
    ? await prisma.tag.findUnique({ where: { name: "proteinreich" } })
    : await prisma.tag.upsert({ where: { name: "proteinreich" }, update: {}, create: { name: "proteinreich" } });
  const tagged = new Set(
    tag ? (await prisma.recipeTag.findMany({ where: { tagId: tag.id }, select: { recipeId: true } })).map((t) => t.recipeId) : []
  );

  const recipes = await prisma.recipe.findMany({
    select: { id: true, title: true, proteinPerServing: true, caloriesPerServing: true },
    orderBy: { createdAt: "asc" },
  });

  let added = 0;
  let removed = 0;
  for (const r of recipes) {
    const want = isProteinRich(r.proteinPerServing, r.caloriesPerServing) === true;
    const has = tagged.has(r.id);
    if (want === has) continue;
    const werte = `${r.proteinPerServing ?? "?"} g Eiweiß, ${r.caloriesPerServing ?? "?"} kcal`;
    if (!dryRun) {
      if (want) await prisma.recipeTag.upsert({
          where: { recipeId_tagId: { recipeId: r.id, tagId: tag!.id } },
          update: {},
          create: { recipeId: r.id, tagId: tag!.id },
        });
      else await prisma.recipeTag.deleteMany({ where: { recipeId: r.id, tagId: tag!.id } });
    }
    console.log(`${want ? "+" : "-"} ${r.title} (${werte})`);
    if (want) added++;
    else removed++;
  }

  console.log(
    `\nFertig${dryRun ? " (Probelauf, schreibt nichts)" : ""}. ${recipes.length} Rezepte geprüft, ${added} Tag gesetzt, ${removed} Tag entfernt.`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
