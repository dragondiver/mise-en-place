import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { updateRecipeSchema } from "@/lib/validators";
import { estimateNutrition } from "@/lib/ai";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
      favorites: { where: { userId: user.id } },
      createdBy: { select: { name: true } },
      notes: {
        include: { user: { select: { name: true } } },
        orderBy: { createdAt: "desc" as const },
      },
    },
  });

  if (!recipe) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(recipe);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const body = await request.json();
  const parsed = updateRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { tags, ingredients, ...recipeData } = parsed.data;

  let newTagRecords: { tagId: string }[] | undefined;
  if (tags !== undefined) {
    const tagNames = tags.map((t) => t.trim().toLowerCase());
    if (tagNames.length > 0) {
      await prisma.tag.createMany({ data: tagNames.map((name) => ({ name })), skipDuplicates: true });
    }
    const tagRows = tagNames.length > 0
      ? await prisma.tag.findMany({ where: { name: { in: tagNames } }, select: { id: true } })
      : [];
    newTagRecords = tagRows.map((t) => ({ tagId: t.id }));
  }

  let newIngredientRecords: Array<{ amount: number; unit: string; ingredientId: string }> | undefined;
  if (ingredients !== undefined) {
    await prisma.ingredient.createMany({
      data: ingredients.map((i) => ({ name: i.name, category: i.category })),
      skipDuplicates: true,
    });
    const ingredientRows = await prisma.ingredient.findMany({
      where: { name: { in: ingredients.map((i) => i.name) } },
      select: { id: true, name: true },
    });
    const ingredientById = new Map(ingredientRows.map((r) => [r.name, r.id]));
    newIngredientRecords = ingredients.map((i) => ({
      amount: i.amount,
      unit: i.unit,
      ingredientId: ingredientById.get(i.name)!,
    }));
  }

  // Only atomic writes inside the transaction
  const recipe = await prisma.$transaction(async (tx) => {
    if (tags !== undefined) await tx.recipeTag.deleteMany({ where: { recipeId: id } });
    if (ingredients !== undefined) await tx.recipeIngredient.deleteMany({ where: { recipeId: id } });

    return tx.recipe.update({
      where: { id },
      data: {
        ...recipeData,
        ...(recipeData.instructions && { instructions: recipeData.instructions as string[] }),
        ...(newTagRecords && { tags: { create: newTagRecords } }),
        ...(newIngredientRecords && { ingredients: { create: newIngredientRecords } }),
      },
      include: {
        tags: { include: { tag: true } },
        ingredients: { include: { ingredient: true } },
      },
    });
  });

  const needsNutritionUpdate = parsed.data.ingredients !== undefined || parsed.data.servings !== undefined;

  if (needsNutritionUpdate) {
    const ingredientsForNutrition = recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount),
      unit: ri.unit,
    }));

    const nutrition = await estimateNutrition(ingredientsForNutrition, recipe.servings);

    if (nutrition) {
      await prisma.$transaction(async (tx) => {
        await tx.recipe.update({
          where: { id },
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
        await syncProteinreichTag(id, nutrition.proteinPerServing, tx);
      });
      return NextResponse.json({ ...recipe, ...nutrition });
    }
  }

  return NextResponse.json(recipe);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const { count } = await prisma.recipe.deleteMany({
    where: { id, familyId: user.familyId },
  });
  if (count === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
