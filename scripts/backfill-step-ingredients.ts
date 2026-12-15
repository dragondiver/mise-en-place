/**
 * Zuordnung "Schritt -> Zutaten" für bestehende Rezepte nachtragen (#221).
 *
 *   npx tsx scripts/backfill-step-ingredients.ts --dry-run   # zeigt, was geändert würde, schreibt nichts
 *   npx tsx scripts/backfill-step-ingredients.ts             # nur Rezepte ohne gültige Zuordnung
 *   npx tsx scripts/backfill-step-ingredients.ts --all       # alle Rezepte neu berechnen
 *
 * Der Probelauf ruft das Modell trotzdem auf (sonst gäbe es nichts zu zeigen);
 * nur das Schreiben entfällt. Ohne ANTHROPIC_API_KEY schlägt jeder Aufruf fehl
 * und das Rezept bleibt unverändert.
 * Anleitung: docs/koch-ansicht-zuordnung-nachlauf.md
 */
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { buildCookView, type CookRecipeInput } from "../src/lib/cook-view";
import { computeStepIngredients } from "../src/lib/step-ingredients-ai";
import { INGREDIENT_ORDER } from "../src/lib/ingredient-order";
import { hasCurrentAssignment, nothingToAssign, storedStepsForTab } from "../src/lib/step-ingredients";

const dryRun = process.argv.includes("--dry-run");
const all = process.argv.includes("--all");

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const recipes = await prisma.recipe.findMany({
    include: { ingredients: { include: { ingredient: true }, orderBy: INGREDIENT_ORDER } },
    orderBy: { createdAt: "asc" },
  });

  const withView = recipes.map((r) => {
    const input = r as unknown as CookRecipeInput;
    return { recipe: r, input, view: buildCookView(input) };
  });
  // Rezepte ohne Schritte oder ohne Zutaten haben nichts zuzuordnen, auch mit --all.
  const candidates = withView.filter((x) => !nothingToAssign(x.view));
  const todo = all ? candidates : candidates.filter((x) => !hasCurrentAssignment(x.recipe.stepIngredients, x.view));
  console.log(
    `${todo.length} von ${recipes.length} Rezepten zu berechnen, ${recipes.length - candidates.length} ohne Schritte oder Zutaten (nichts zuzuordnen)${dryRun ? " (Probelauf, schreibt nichts)" : ""}.`
  );

  let success = 0;
  let failed = 0;
  for (const [i, { recipe, input, view }] of todo.entries()) {
    const stored = await computeStepIngredients({ ...input, title: recipe.title });
    if (!stored) {
      console.log(`[${i + 1}/${todo.length}] ⚠ ${recipe.title}: keine Zuordnung, übersprungen`);
      failed++;
      continue;
    }
    if (!dryRun) {
      await prisma.recipe.update({
        where: { id: recipe.id },
        data: { stepIngredients: stored as unknown as Prisma.InputJsonValue },
      });
    }
    const hadBefore = hasCurrentAssignment(recipe.stepIngredients, view) ? "ersetzt" : "neu";
    console.log(`[${i + 1}/${todo.length}] ✓ ${recipe.title} (${hadBefore})`);
    view.tabs.forEach((tab, t) => {
      const steps = storedStepsForTab(stored, t, tab);
      if (!steps) return;
      if (tab.name) console.log(`    ${tab.name}`);
      steps.forEach((idx, s) => {
        const names = idx ? idx.map((n) => tab.ingredients[n]?.name).join(", ") || "–" : "(Namensvergleich)";
        console.log(`    ${s + 1}. ${tab.steps[s].slice(0, 50).replace(/\s+/g, " ")} → ${names}`);
      });
    });
    success++;
  }

  console.log(`\nFertig. ${success} berechnet, ${failed} vom Modell ohne brauchbare Zuordnung.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
