import "dotenv/config"; // For direct tsx execution outside Prisma CLI
import { PrismaClient, RecipeSource, Unit } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const existing = await prisma.user.findUnique({
    where: { email: "koch@example.com" },
  });
  if (existing) {
    console.log("Seed already applied, skipping.");
    return;
  }

  // 1. Family
  const family = await prisma.family.create({
    data: { name: "Mustermann Familie" },
  });

  // 2. User
  const passwordHash = await bcrypt.hash("Rezept123456!", 12);
  const user = await prisma.user.create({
    data: {
      email: "koch@example.com",
      name: "Florian",
      passwordHash,
      familyId: family.id,
    },
  });

  // 3. Tags
  const tagNames = [
    "schnell",
    "vegetarisch",
    "italienisch",
    "deutsch",
    "asiatisch",
    "gesund",
  ];
  const tags: Record<string, string> = {};
  for (const name of tagNames) {
    const tag = await prisma.tag.create({ data: { name } });
    tags[name] = tag.id;
  }

  // 4. Ingredients
  const ingredientDefs: { name: string; category: string }[] = [
    { name: "Spaghetti", category: "Nudeln, Reis & Getreide" },
    { name: "Speck", category: "Fleisch & Fisch" },
    { name: "Eier", category: "Milchprodukte & Eier" },
    { name: "Parmesan", category: "Milchprodukte & Eier" },
    { name: "Knoblauch", category: "Obst & Gemüse" },
    { name: "Olivenöl", category: "Öle & Essig" },
    { name: "Kartoffeln", category: "Obst & Gemüse" },
    { name: "Zwiebeln", category: "Obst & Gemüse" },
    { name: "Butter", category: "Milchprodukte & Eier" },
    { name: "Milch", category: "Milchprodukte & Eier" },
    { name: "Salz", category: "Gewürze & Kräuter" },
    { name: "Pfeffer", category: "Gewürze & Kräuter" },
  ];
  const ingredients: Record<string, string> = {};
  for (const def of ingredientDefs) {
    const ing = await prisma.ingredient.create({ data: def });
    ingredients[def.name] = ing.id;
  }

  // 5a. Recipe 1: Spaghetti Carbonara
  const carbonara = await prisma.recipe.create({
    data: {
      title: "Spaghetti Carbonara",
      description:
        "Ein klassisches italienisches Pastagericht mit cremiger Eier-Käse-Sauce und knusprigem Speck.",
      servings: 4,
      prepTime: 10,
      cookTime: 15,
      instructions: [
        "Einen großen Topf mit Salzwasser zum Kochen bringen und die Spaghetti nach Packungsanleitung al dente kochen.",
        "Den Speck in kleine Würfel schneiden und in einer großen Pfanne ohne Öl knusprig ausbraten.",
        "Knoblauch schälen, fein hacken und kurz mit dem Speck anbraten, dann die Pfanne vom Herd nehmen.",
        "Eier und geriebenen Parmesan in einer Schüssel verquirlen, großzügig pfeffern.",
        "Die abgetropften Spaghetti direkt in die Pfanne mit Speck geben. Etwas Kochwasser aufbewahren.",
        "Die Ei-Käse-Mischung über die Pasta gießen, gut vermischen und bei Bedarf etwas Kochwasser hinzufügen, bis die Sauce cremig ist. Sofort servieren.",
      ],
      source: RecipeSource.manual,
      language: "de",
      createdById: user.id,
      familyId: family.id,
      tags: {
        create: [
          { tag: { connect: { id: tags["italienisch"] } } },
          { tag: { connect: { id: tags["schnell"] } } },
        ],
      },
      ingredients: {
        create: [
          {
            position: 0,
            amount: 400,
            unit: Unit.g,
            ingredient: { connect: { id: ingredients["Spaghetti"] } },
          },
          {
            position: 1,
            amount: 200,
            unit: Unit.g,
            ingredient: { connect: { id: ingredients["Speck"] } },
          },
          {
            position: 2,
            amount: 4,
            unit: Unit.stueck,
            ingredient: { connect: { id: ingredients["Eier"] } },
          },
          {
            position: 3,
            amount: 100,
            unit: Unit.g,
            ingredient: { connect: { id: ingredients["Parmesan"] } },
          },
          {
            position: 4,
            amount: 1,
            unit: Unit.prise,
            ingredient: { connect: { id: ingredients["Pfeffer"] } },
          },
        ],
      },
    },
  });

  // 5b. Recipe 2: Kartoffelpüree
  const puree = await prisma.recipe.create({
    data: {
      title: "Kartoffelpüree",
      description:
        "Cremiges, butterweiches Kartoffelpüree – ein klassischer deutscher Beilage-Klassiker.",
      servings: 4,
      prepTime: 15,
      cookTime: 20,
      instructions: [
        "Kartoffeln schälen, in gleichmäßige Stücke schneiden und in gesalzenem Wasser ca. 20 Minuten weich kochen.",
        "Das Kochwasser abgießen und die Kartoffeln kurz ausdampfen lassen.",
        "Milch in einem kleinen Topf erwärmen.",
        "Die Butter zu den Kartoffeln geben und alles mit einem Kartoffelstampfer oder Handmixer zu einem glatten Püree verarbeiten.",
        "Die warme Milch nach und nach einrühren, bis das Püree die gewünschte Konsistenz hat.",
        "Mit Salz und Pfeffer abschmecken und sofort servieren.",
      ],
      source: RecipeSource.manual,
      language: "de",
      createdById: user.id,
      familyId: family.id,
      tags: {
        create: [
          { tag: { connect: { id: tags["deutsch"] } } },
          { tag: { connect: { id: tags["vegetarisch"] } } },
        ],
      },
      ingredients: {
        create: [
          {
            position: 0,
            amount: 1,
            unit: Unit.kg,
            ingredient: { connect: { id: ingredients["Kartoffeln"] } },
          },
          {
            position: 1,
            amount: 50,
            unit: Unit.g,
            ingredient: { connect: { id: ingredients["Butter"] } },
          },
          {
            position: 2,
            amount: 200,
            unit: Unit.ml,
            ingredient: { connect: { id: ingredients["Milch"] } },
          },
          {
            position: 3,
            amount: 1,
            unit: Unit.tl,
            ingredient: { connect: { id: ingredients["Salz"] } },
          },
          {
            position: 4,
            amount: 1,
            unit: Unit.prise,
            ingredient: { connect: { id: ingredients["Pfeffer"] } },
          },
        ],
      },
    },
  });

  console.log(`Created family: ${family.name} (${family.id})`);
  console.log(`Created user: ${user.email} (${user.id})`);
  console.log(`Created ${tagNames.length} tags`);
  console.log(`Created ${ingredientDefs.length} ingredients`);
  console.log(`Created recipe: ${carbonara.title} (${carbonara.id})`);
  console.log(`Created recipe: ${puree.title} (${puree.id})`);
  console.log(
    "Seed complete: 2 recipes, user: koch@example.com / Rezept123456!"
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
