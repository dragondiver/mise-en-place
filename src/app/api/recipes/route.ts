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

  const recipe = await prisma.$transaction(async (tx) => {
    // Sequential upserts — concurrent queries on a single transaction
    // connection cause serialization overhead and timeout with many items.
    const tagRecords = [];
    for (const tagName of tags) {
      const normalizedName = tagName.trim().toLowerCase();
      const tag = await tx.tag.upsert({
        where: { name: normalizedName },
        update: {},
        create: { name: normalizedName },
      });
      tagRecords.push({ tagId: tag.id });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ingredientRecords: any[] = [];
    const seenIngredientIds = new Map<string, number>(); // ingredientId → index in ingredientRecords
    for (const ing of ingredients) {
      const ingredient = await tx.ingredient.upsert({
        where: { name: ing.name },
        update: {},
        create: { name: ing.name, category: ing.category },
      });
      const existingIdx = seenIngredientIds.get(ingredient.id);
      if (existingIdx !== undefined) {
        // Merge: add amounts when units match, otherwise keep first occurrence
        const existing = ingredientRecords[existingIdx];
        if (existing.unit === ing.unit && existing.amount != null && ing.amount != null) {
          existing.amount += ing.amount;
        }
      } else {
        seenIngredientIds.set(ingredient.id, ingredientRecords.length);
        ingredientRecords.push({ amount: ing.amount, unit: ing.unit, ingredientId: ingredient.id });
      }
    }

    return tx.recipe.create({
      data: {
        ...recipeData,
        instructions: recipeData.instructions as string[],
        createdById: user.id,
        familyId: user.familyId,
        tags: { create: tagRecords },
        ingredients: { create: ingredientRecords },
      },
      include: {
        tags: { include: { tag: true } },
        ingredients: { include: { ingredient: true } },
      },
    });
  });

  const ingredientsForNutrition = recipe.ingredients.map((ri) => ({
    name: ri.ingredient.name,
    amount: Number(ri.amount),
    unit: ri.unit,
  }));

  const nutrition = await estimateNutrition(ingredientsForNutrition, recipe.servings);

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
  }

  return NextResponse.json({ ...recipe, ...(nutrition ?? {}) }, { status: 201 });
}
