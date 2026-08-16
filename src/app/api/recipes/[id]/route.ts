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

  // updateRecipeSchema erbt Vorgabewerte von createRecipeSchema
  // (servings: 4, tags: [], source: "manual", language: "de"). Wuerde man
  // parsed.data direkt schreiben, setzte ein PUT mit nur { title } die
  // Portionen auf 4 zurueck, die Quelle auf "manual" und loeschte alle Tags.
  // Also zaehlt, was der Aufrufer wirklich geschickt hat.
  const gesendet = new Set(Object.keys(body as Record<string, unknown>));
  const nurGesendet = Object.fromEntries(
    Object.entries(parsed.data).filter(([k]) => gesendet.has(k)),
  ) as Partial<typeof parsed.data>;

  const { tags, ingredients, ...recipeData } = nurGesendet;

  // Upsert shared lookup data outside any transaction to avoid timeout
  let newTagRecords: { tagId: string }[] | undefined;
  if (tags !== undefined) {
    newTagRecords = [];
    for (const tagName of tags) {
      const tag = await prisma.tag.upsert({
        where: { name: tagName.trim().toLowerCase() },
        update: {},
        create: { name: tagName.trim().toLowerCase() },
      });
      newTagRecords.push({ tagId: tag.id });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let newIngredientRecords: any[] | undefined;
  if (ingredients !== undefined) {
    newIngredientRecords = [];
    for (const ing of ingredients) {
      const ingredient = await prisma.ingredient.upsert({
        where: { name: ing.name },
        update: {},
        create: { name: ing.name, category: ing.category },
      });
      newIngredientRecords.push({ amount: ing.amount, unit: ing.unit, ingredientId: ingredient.id });
    }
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

  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.recipe.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
