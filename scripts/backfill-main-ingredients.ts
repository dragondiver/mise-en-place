/**
 * Hauptzutaten für bestehende Rezepte nachtragen (#169).
 * Anleitung: docs/kochbuch-hauptzutaten-nachlauf.md
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { identifyMainIngredients } from "../src/lib/ai";

const dryRun = process.argv.includes("--dry-run");
const all = process.argv.includes("--all");

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const recipes = await prisma.recipe.findMany({
    include: { ingredients: { include: { ingredient: true } } },
    orderBy: { createdAt: "asc" },
  });

  // Schon vergebene Namen je Familie. Sie wachsen im Lauf, damit dieselbe
  // Zutat über alle Rezepte denselben Namen bekommt.
  const known = new Map<string, Set<string>>();
  const namesOf = (familyId: string) => {
    let set = known.get(familyId);
    if (!set) known.set(familyId, (set = new Set()));
    return set;
  };
  if (!all) {
    for (const r of recipes) r.mainIngredients.forEach((n) => namesOf(r.familyId).add(n));
  }

  const todo = all ? recipes : recipes.filter((r) => r.mainIngredients.length === 0);
  console.log(`${todo.length} von ${recipes.length} Rezepten zu beurteilen${dryRun ? " (Probelauf, schreibt nichts)" : ""}.`);

  let success = 0;
  let failed = 0;
  for (const [i, r] of todo.entries()) {
    const names = await identifyMainIngredients(
      r.title,
      r.ingredients.map((ri) => ri.ingredient.name),
      [...namesOf(r.familyId)]
    );
    if (!names) {
      console.log(`[${i + 1}/${todo.length}] ⚠ ${r.title}: kein Urteil, übersprungen`);
      failed++;
      continue;
    }
    names.forEach((n) => namesOf(r.familyId).add(n));
    if (!dryRun) {
      await prisma.recipe.update({ where: { id: r.id }, data: { mainIngredients: names } });
    }
    console.log(`[${i + 1}/${todo.length}] ✓ ${r.title}: ${names.join(", ")}`);
    success++;
  }

  console.log(`\nFertig. ${success} erfolgreich, ${failed} ohne Urteil.`);
  for (const [familyId, names] of known) {
    console.log(`Familie ${familyId}: ${names.size} Index-Einträge: ${[...names].sort((a, b) => a.localeCompare(b, "de")).join(", ")}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
