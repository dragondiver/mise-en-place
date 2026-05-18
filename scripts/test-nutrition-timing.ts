import { estimateNutrition } from "../src/lib/ai";

// Zutaten wie sie vom NDR-Rezept kommen (29 Zutaten)
const ingredients = [
  { name: "Hähnchenbrustfilet", amount: 600, unit: "g" },
  { name: "Naturjoghurt", amount: 200, unit: "g" },
  { name: "Zitronensaft", amount: 2, unit: "el" },
  { name: "Tandoori-Gewürzmischung", amount: 2, unit: "el" },
  { name: "Knoblauchzehe", amount: 2, unit: "stueck" },
  { name: "Ingwer", amount: 1, unit: "el" },
  { name: "Salz", amount: 1, unit: "tl" },
  { name: "Öl", amount: 2, unit: "el" },
  { name: "Quinoa", amount: 200, unit: "g" },
  { name: "Gemüsebrühe", amount: 400, unit: "ml" },
  { name: "Tomate", amount: 3, unit: "stueck" },
  { name: "Gurke", amount: 1, unit: "stueck" },
  { name: "rote Zwiebel", amount: 1, unit: "stueck" },
  { name: "Petersilie", amount: 1, unit: "bund" },
  { name: "Minze", amount: 0.5, unit: "bund" },
  { name: "Olivenöl", amount: 3, unit: "el" },
  { name: "Zitronensaft", amount: 2, unit: "el" },
  { name: "Salz", amount: 1, unit: "tl" },
  { name: "Pfeffer", amount: 1, unit: "tl" },
];

async function main() {
  const t0 = Date.now();
  console.log(`\n=== estimateNutrition Timing Test ===`);
  console.log(`${ingredients.length} Zutaten, 4 Portionen\n`);

  const result = await estimateNutrition(ingredients, 4);
  console.log(`\nDauer: ${Date.now() - t0}ms`);
  console.log(`Ergebnis:`, result);
}

main();
