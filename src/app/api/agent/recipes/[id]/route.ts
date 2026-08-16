import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { updateRecipeSchema } from "@/lib/validators";
import { estimateNutrition } from "@/lib/ai";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";
import { requireAgentAuth } from "@/lib/agent-auth";

/**
 * GET /api/agent/recipes/[id] — Rezept lesen.
 *
 * Das KI-Telefon braucht das, um ein gespeichertes Rezept zu ändern, ohne
 * es im Gespräch komplett neu diktiert zu bekommen.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: agent.familyId },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
    },
  });
  if (!recipe) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json(recipe);
}

/**
 * PUT /api/agent/recipes/[id] — bestehendes Rezept überschreiben.
 *
 * Gedacht für den Fall „mach das nochmal, aber mit Hähnchen": das Telefon
 * hat das Rezept schon gespeichert und soll es ändern, statt eine zweite,
 * fast identische Fassung anzulegen.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const body = await request.json();
  const parsed = updateRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error(
      "[PUT /api/agent/recipes/[id]] Validation failed:",
      JSON.stringify(parsed.error.flatten().fieldErrors, null, 2),
    );
    return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  // Familien-Scope: ein Agent darf nur Rezepte seiner eigenen Familie ändern.
  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: agent.familyId },
    select: { id: true },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // updateRecipeSchema erbt Vorgabewerte von createRecipeSchema (tags: [],
  // source: "manual", language: "de"). Wuerde man parsed.data direkt
  // schreiben, setzte ein PUT mit nur { servings: 6 } stillschweigend die
  // Tags zurueck und ueberschriebe die Quelle. Also zaehlt, was der
  // Aufrufer wirklich geschickt hat.
  const gesendet = new Set(Object.keys(body as Record<string, unknown>));
  const nurGesendet = Object.fromEntries(
    Object.entries(parsed.data).filter(([k]) => gesendet.has(k)),
  ) as Partial<typeof parsed.data>;

  const { tags, ingredients, components, ...recipeData } = nurGesendet;

  // Lookup-Tabellen ausserhalb der Transaktion fuellen — sonst laeuft die
  // Transaktion gegen die entfernte DB in den Timeout.
  let newTagRecords: { tagId: string }[] | undefined;
  if (tags !== undefined) {
    const tagNames = tags.map((t) => t.trim().toLowerCase());
    if (tagNames.length > 0) {
      await prisma.tag.createMany({
        data: tagNames.map((name) => ({ name })),
        skipDuplicates: true,
      });
      const tagRows = await prisma.tag.findMany({
        where: { name: { in: tagNames } },
        select: { id: true },
      });
      newTagRecords = tagRows.map((t) => ({ tagId: t.id }));
    } else {
      newTagRecords = [];
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let newIngredientRecords: any[] | undefined;
  if (ingredients !== undefined) {
    await prisma.ingredient.createMany({
      data: ingredients.map((i) => ({ name: i.name, category: i.category })),
      skipDuplicates: true,
    });
    const ingredientRows = await prisma.ingredient.findMany({
      where: { name: { in: ingredients.map((i) => i.name) } },
      select: { id: true, name: true },
    });
    const idByName = new Map(ingredientRows.map((r) => [r.name, r.id]));
    newIngredientRecords = ingredients.map((i) => ({
      amount: i.amount,
      unit: i.unit,
      ingredientId: idByName.get(i.name)!,
    }));
  }

  const recipe = await prisma.$transaction(async (tx) => {
    if (tags !== undefined) await tx.recipeTag.deleteMany({ where: { recipeId: id } });
    if (ingredients !== undefined) {
      await tx.recipeIngredient.deleteMany({ where: { recipeId: id } });
    }

    return tx.recipe.update({
      where: { id },
      data: {
        ...recipeData,
        ...(recipeData.instructions && { instructions: recipeData.instructions as string[] }),
        ...(components !== undefined && { components: components ?? undefined }),
        ...(newTagRecords && { tags: { create: newTagRecords } }),
        ...(newIngredientRecords && { ingredients: { create: newIngredientRecords } }),
      },
      include: {
        tags: { include: { tag: true } },
        ingredients: { include: { ingredient: true } },
      },
    });
  });

  // Naehrwerte nachrechnen, wenn sich Zutaten oder Portionen geaendert haben.
  // Wie beim POST im Hintergrund: der Anrufer wartet am Telefon.
  if (ingredients !== undefined || recipeData.servings !== undefined) {
    const forNutrition = recipe.ingredients.map((ri) => ({
      name: ri.ingredient.name,
      amount: Number(ri.amount),
      unit: ri.unit as string,
    }));
    try {
      after(async () => {
        const nutrition = await estimateNutrition(forNutrition, recipe.servings);
        if (!nutrition) return;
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
      });
    } catch { /* outside request scope (tests) — skip nutrition */ }
  }

  return NextResponse.json({ id: recipe.id, title: recipe.title });
}
