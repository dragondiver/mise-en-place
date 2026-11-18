import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { estimateNutrition } from "../src/lib/ai";
import { syncProteinreichTag } from "../src/lib/nutrition-helpers";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10000, timeout: 15000 } });

async function main() {
  const recipes = await prisma.recipe.findMany({
    where: { caloriesPerServing: null },
    include: {
      ingredients: { include: { ingredient: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(`${recipes.length} Rezepte ohne Nährwerte gefunden.`);

  if (recipes.length === 0) {
    console.log("Nichts zu tun.");
    return;
  }

  let success = 0;
  let failed = 0;

  for (let i = 0; i < recipes.length; i++) {
    const recipe = recipes[i];
    process.stdout.write(`[${i + 1}/${recipes.length}] ${recipe.title}… `);

    try {
      const ingredients = recipe.ingredients.map((ri) => ({
        name: ri.ingredient.name,
        amount: Number(ri.amount),
        unit: ri.unit,
      }));

      const nutrition = await estimateNutrition(ingredients, recipe.servings);

      if (!nutrition) {
        console.log("⚠ (Schätzung fehlgeschlagen, übersprungen)");
        failed++;
        continue;
      }

      await prisma.$transaction(async (tx) => {
        await tx.recipe.update({
          where: { id: recipe.id },
          data: {
            caloriesPerServing: nutrition.caloriesPerServing,
            proteinPerServing: nutrition.proteinPerServing,
            fatPerServing: nutrition.fatPerServing,
            saturatedFatPerServing: nutrition.saturatedFatPerServing,
            carbsPerServing: nutrition.carbsPerServing,
            sugarPerServing: nutrition.sugarPerServing,
            fiberPerServing: nutrition.fiberPerServing,
          },
        });
        await syncProteinreichTag(recipe.id, nutrition.proteinPerServing, nutrition.caloriesPerServing, tx);
      });

      console.log(`✓ (${Math.round(nutrition.caloriesPerServing)} kcal, ${nutrition.proteinPerServing.toFixed(1)} g Eiweiß)`);
      success++;
    } catch (err) {
      console.log(`✗ ${err instanceof Error ? err.message : String(err)}`);
      failed++;
    }

    // Rate-Limit-Schutz
    if (i < recipes.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  console.log(`\nFertig. ${success} erfolgreich, ${failed} fehlgeschlagen.`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
