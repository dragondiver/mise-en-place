import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { createRecipeSchema } from "@/lib/validators";
import { estimateNutrition } from "@/lib/ai";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";

const VALID_SOURCES = ["manual", "ai_generated", "scanned", "imported"] as const;
type ValidSource = typeof VALID_SOURCES[number];
const isValidSource = (s: string | null): s is ValidSource =>
  s !== null && (VALID_SOURCES as readonly string[]).includes(s);

export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") || "";
  const tag = searchParams.get("tag");
  const favoritesOnly = searchParams.get("favorites") === "true";
  const source = searchParams.get("source");

  const recipes = await prisma.recipe.findMany({
    where: {
      familyId: user.familyId,
      ...(search && {
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ],
      }),
      ...(tag && { tags: { some: { tag: { name: tag } } } }),
      ...(favoritesOnly && {
        favorites: { some: { userId: user.id } },
      }),
      ...(isValidSource(source) && { source }),
    },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
      favorites: { where: { userId: user.id } },
      createdBy: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json(recipes);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = createRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error("[POST /api/recipes] Validation failed:", JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
    console.error("[POST /api/recipes] Raw body:", JSON.stringify(body, null, 2));
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const { tags, ingredients, ...recipeData } = parsed.data;
  const t0 = Date.now();
  const tlog = (msg: string) => console.log(`[post-recipes] +${Date.now() - t0}ms ${msg}`);
  tlog(`START — ${tags.length} tags, ${ingredients.length} ingredients`);

  // Upsert shared lookup data outside the transaction to avoid timeout with many items
  const tagRecords = [];
  for (const tagName of tags) {
    const normalizedName = tagName.trim().toLowerCase();
    const tag = await prisma.tag.upsert({
      where: { name: normalizedName },
      update: {},
      create: { name: normalizedName },
    });
    tagRecords.push({ tagId: tag.id });
  }
  tlog(`tags upserted (${tags.length})`);

  const ingredientRecords = [];
  for (const ing of ingredients) {
    const ingredient = await prisma.ingredient.upsert({
      where: { name: ing.name },
      update: {},
      create: { name: ing.name, category: ing.category },
    });
    ingredientRecords.push({ amount: ing.amount, unit: ing.unit, ingredientId: ingredient.id });
  }
  tlog(`ingredients upserted (${ingredients.length})`);

  // Create recipe without nested writes to avoid implicit transaction timeout
  const recipe = await prisma.recipe.create({
    data: {
      ...recipeData,
      instructions: recipeData.instructions as string[],
      createdById: user.id,
      familyId: user.familyId,
      tags: { create: tagRecords },
    },
  });
  tlog(`recipe created`);

  // Insert ingredients separately — createMany is a single statement, no transaction needed
  await prisma.recipeIngredient.createMany({
    data: ingredientRecords.map((r) => ({ ...r, recipeId: recipe.id })),
  });
  tlog(`recipeIngredients created`);

  const ingredientsForNutrition = ingredients.map((ing) => ({
    name: ing.name,
    amount: Number(ing.amount),
    unit: ing.unit as string,
  }));

  const nutrition = await estimateNutrition(ingredientsForNutrition, recipe.servings);
  tlog(`estimateNutrition done`);

  if (nutrition) {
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
      await syncProteinreichTag(recipe.id, nutrition.proteinPerServing, tx);
    });
    tlog(`nutrition transaction done`);
  }

  const created = await prisma.recipe.findUnique({
    where: { id: recipe.id },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
    },
  });
  tlog(`DONE`);

  return NextResponse.json({ ...created, ...(nutrition ?? {}) }, { status: 201 });
}
