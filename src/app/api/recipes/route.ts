import { NextRequest, NextResponse, after } from "next/server";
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

  const { tags, ingredients, components: clientComponents, ...recipeData } = parsed.data;

  // Auto-classify components if client didn't send any and title/structure suggests multi-component meal
  let components = clientComponents;
  const titleSuggestsMulti = /\s+mit\s+\S+\s+\S+|\s+&\s+|\s+\+\s+|\s+und\s+/i.test(recipeData.title);
  if (!components && titleSuggestsMulti && ingredients.length >= 6) {
    try {
      const { classifyComponentsWithAI } = await import("@/lib/ai");
      const classified = await classifyComponentsWithAI(
        recipeData.title,
        ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
        recipeData.instructions as string[]
      );
      if (classified) {
        const { guessComponentEmoji } = await import("@/lib/component-emoji");
        components = classified.map((c) => ({
          name: c.name,
          emoji: guessComponentEmoji(c.name),
          ingredients: c.ingredientIndices
            .map((idx) => ingredients[idx])
            .filter(Boolean)
            .map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
          instructions: [],
        }));
      }
    } catch (err) {
      console.error("[POST /api/recipes] component classification failed:", err);
    }
  }
  // Batch-upsert: createMany(skipDuplicates) + findMany = 2 queries statt N
  const tagNames = tags.map((t) => t.trim().toLowerCase());
  if (tagNames.length > 0) {
    await prisma.tag.createMany({ data: tagNames.map((name) => ({ name })), skipDuplicates: true });
  }
  const tagRows = tagNames.length > 0
    ? await prisma.tag.findMany({ where: { name: { in: tagNames } }, select: { id: true } })
    : [];
  const tagRecords = tagRows.map((t) => ({ tagId: t.id }));
  const ingredientNames = ingredients.map((i) => i.name);
  await prisma.ingredient.createMany({
    data: ingredients.map((i) => ({ name: i.name, category: i.category })),
    skipDuplicates: true,
  });
  const ingredientRows = await prisma.ingredient.findMany({
    where: { name: { in: ingredientNames } },
    select: { id: true, name: true },
  });
  const ingredientById = new Map(ingredientRows.map((r) => [r.name, r.id]));
  const ingredientRecords = ingredients.map((i) => ({
    amount: i.amount,
    unit: i.unit,
    ingredientId: ingredientById.get(i.name)!,
  }));

  // Create recipe without nested writes to avoid implicit transaction timeout
  const recipe = await prisma.recipe.create({
    data: {
      ...recipeData,
      instructions: recipeData.instructions as string[],
      components: components ?? undefined,
      createdById: user.id,
      familyId: user.familyId,
      tags: { create: tagRecords },
    },
  });
  // Insert ingredients separately — createMany is a single statement, no transaction needed
  await prisma.recipeIngredient.createMany({
    data: ingredientRecords.map((r) => ({ ...r, recipeId: recipe.id })),
  });
  const ingredientsForNutrition = ingredients.map((ing) => ({
    name: ing.name,
    amount: Number(ing.amount),
    unit: ing.unit as string,
  }));

  // Fire-and-forget: Nährwerte nach Response berechnen
  // try/catch weil `after()` außerhalb des Request-Scopes (z.B. Integration-Tests) wirft
  try {
    after(async () => {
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
    });
  } catch { /* outside request scope (e.g. tests) — skip nutrition */ }

  const created = await prisma.recipe.findUnique({
    where: { id: recipe.id },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
    },
  });
  return NextResponse.json(created, { status: 201 });
}
