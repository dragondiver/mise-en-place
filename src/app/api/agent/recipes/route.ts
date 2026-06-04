import { NextRequest, NextResponse, after } from "next/server";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { createRecipeSchema } from "@/lib/validators";
import { estimateNutrition } from "@/lib/ai";
import { syncProteinreichTag } from "@/lib/nutrition-helpers";

const AGENT_SECRET = process.env.AGENT_SECRET;
const FAMILY_EMAIL = process.env.AGENT_FAMILY_EMAIL;

async function requireAgentAuth(): Promise<{ familyId: string; userId: string } | null> {
  const headersList = await headers();
  const auth = headersList.get("authorization");
  if (!auth || !AGENT_SECRET || auth !== `Bearer ${AGENT_SECRET}`) return null;
  if (!FAMILY_EMAIL) return null;

  const user = await prisma.user.findUnique({
    where: { email: FAMILY_EMAIL },
    select: { id: true, familyId: true },
  });
  if (!user?.familyId) return null;
  return { familyId: user.familyId, userId: user.id };
}

export async function POST(request: NextRequest) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const parsed = createRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error("[POST /api/agent/recipes] Validation failed:", JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { tags, ingredients, components, ...recipeData } = parsed.data;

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

  const recipe = await prisma.recipe.create({
    data: {
      ...recipeData,
      instructions: recipeData.instructions as string[],
      components: components ?? undefined,
      createdById: agent.userId,
      familyId: agent.familyId,
      tags: { create: tagRecords },
    },
  });
  await prisma.recipeIngredient.createMany({
    data: ingredientRecords.map((r) => ({ ...r, recipeId: recipe.id })),
  });

  const ingredientsForNutrition = ingredients.map((ing) => ({
    name: ing.name,
    amount: Number(ing.amount),
    unit: ing.unit as string,
  }));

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
  } catch { /* outside request scope (tests) — skip nutrition */ }

  return NextResponse.json(
    {
      id: recipe.id,
      title: recipe.title,
    },
    { status: 201 },
  );
}
