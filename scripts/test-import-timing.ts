import { scrapeRecipesFromUrl } from "../src/lib/recipe-scraper";

const url = process.argv[2] ?? "https://www.ndr.de/ratgeber/kochen/rezepte/tandoori-haehnchenspiesse-mit-lauwarmem-quinoa-taboule,tandoorihuhn-100.html";

async function main() {
  const result = await scrapeRecipesFromUrl(url);
  result.recipes.forEach((r, i) => {
    console.log(`[${i}] ${r.title}`);
    console.log(`  imageUrl: ${r.imageUrl}`);
    console.log(`  ingredients: ${r.ingredients.length}`);
    console.log(`  instructions: ${r.instructions.length}`);
  });
}

main();
