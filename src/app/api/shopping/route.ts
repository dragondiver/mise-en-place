import { NextRequest, NextResponse } from "next/server";
import type { Unit } from "@prisma/client";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { generateShoppingListSchema } from "@/lib/validators";
import {
  buildListItems,
  recategorizeListItems,
  regenerateListItems,
  withoutCoveredSprigs,
} from "@/lib/shopping";
import { mergeListItems } from "@/lib/shopping-merge";
import { boughtForRecipes, carryBought, subtractBought, type RecipeAmounts } from "@/lib/shopping-bought";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const lists = await prisma.shoppingList.findMany({
    where: { familyId: user.familyId },
    include: {
      items: {
        include: { ingredient: true },
        orderBy: { ingredient: { category: "asc" } },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const result = lists.map((list) => ({
    id: list.id,
    name: list.name,
    startDate: list.startDate,
    endDate: list.endDate,
    items: list.items.map((item) => ({
      id: item.id,
      amount: String(item.amount),
      unit: item.unit,
      checked: item.checked,
      isDynamic: !item.isManual,
      ingredient: {
        id: item.ingredient.id,
        name: item.ingredient.name,
        category: item.ingredient.category,
      },
    })),
  }));

  return NextResponse.json(result);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = generateShoppingListSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);

  // What is ticked off on the old list still covers recipes that lie ahead. To
  // tell which, the plan is also read from the old list's start to the last meal.
  const [previous, lastMeal] = await Promise.all([
    prisma.shoppingList.findFirst({ where: { familyId: user.familyId }, select: { startDate: true } }),
    prisma.mealPlan.findFirst({
      where: { familyId: user.familyId },
      orderBy: { date: "desc" },
      select: { date: true },
    }),
  ]);
  const planEnd = lastMeal && lastMeal.date > endDate ? lastMeal.date : endDate;
  const planSpan = previous
    ? { from: previous.startDate < startDate ? previous.startDate : startDate, to: planEnd }
    : undefined;

  // Build the new rows first. If that fails (AI, database), the old list and
  // everything added by hand stay as they are (#194), like regenerateListItems.
  let generated;
  try {
    generated = await buildListItems(
      user.familyId, startDate, endDate, body.language || "de", "neue Liste", planSpan
    );
  } catch (e) {
    console.error("[shopping] create AI failed:", e);
    return apiError("ai_aggregation_failed", 502);
  }

  // Enforce one list per family: swap old for new in one transaction
  // (items of the old lists cascade). Carried-over manual items go along;
  // they are read here so nothing added during generation gets lost.
  const list = await prisma.$transaction(async (tx) => {
    // From the current list (if any): ticked rows, unchecked manual items, and
    // what was added by hand onto Wochenplan rows (manualAmount)
    const currentList = await tx.shoppingList.findFirst({
      where: { familyId: user.familyId },
      include: {
        items: {
          where: { OR: [{ checked: true }, { isManual: true }, { manualAmount: { gt: 0 } }] },
          select: {
            checked: true,
            boughtUntil: true,
            recipeAmounts: true,
            ingredientId: true,
            ingredient: { select: { name: true } },
            amount: true,
            manualAmount: true,
            unit: true,
            isManual: true,
          },
        },
      },
    });
    const oldRows = currentList?.items ?? [];
    const bought = carryBought(
      oldRows.filter((item) => item.checked).flatMap((item) => {
        const amount = boughtForRecipes({
          amount: Number(item.amount), manualAmount: Number(item.manualAmount), isManual: item.isManual,
        });
        if (amount === null) return [];
        return [{
          ingredientId: item.ingredientId,
          name: item.ingredient.name,
          amount,
          unit: item.unit as string,
          recipeAmounts: item.recipeAmounts as RecipeAmounts,
          until: item.boughtUntil ?? currentList!.endDate,
        }];
      }),
      currentList?.startDate ?? startDate,
      startDate,
      generated.needIn
    );
    const manualItemsToKeep = oldRows.filter((item) => !item.checked).map((item) => ({
      ingredientId: item.ingredientId,
      name: item.ingredient.name,
      amount: item.isManual ? item.amount : item.manualAmount,
      unit: item.unit,
    }));

    await tx.shoppingList.deleteMany({ where: { familyId: user.familyId } });
    const created = await tx.shoppingList.create({
      data: {
        name: parsed.data.name,
        startDate,
        endDate,
        familyId: user.familyId,
      },
    });
    const openPlanRows = subtractBought(
      withoutCoveredSprigs(
        generated.items,
        manualItemsToKeep.map((item) => ({ name: item.name, amount: Number(item.amount), unit: item.unit }))
      ),
      bought,
      generated.recipeIds,
      (id) => generated.needIn(startDate, endDate, id)
    );
    const rows = [
      ...bought.map(({ ingredientId, amount, unit, recipeAmounts, until }) => ({
        ingredientId, amount, unit: unit as Unit, recipeAmounts, checked: true, boughtUntil: until,
      })),
      ...openPlanRows.map(({ ingredientId, amount, unit, recipeAmounts }) => ({
        ingredientId, amount, unit, recipeAmounts, isManual: false,
      })),
      ...manualItemsToKeep.map(({ ingredientId, amount, unit }) => ({ ingredientId, amount, unit, isManual: true })),
    ];
    if (rows.length > 0) {
      await tx.shoppingItem.createMany({
        data: rows.map((row) => ({ ...row, shoppingListId: created.id })),
      });
    }
    return created;
  });

  await mergeListItems(list.id);

  return NextResponse.json(list, { status: 201 });
}

// Refresh an existing list — re-run AI aggregation and re-sort all items by category
export async function PATCH(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body as { language?: string };

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return apiError("invalid_input", 400);

  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return apiError("not_found", 400);

  // Replace the generated rows, keep what was added by hand (#152: the
  // calendar's auto-refresh runs the same steps).
  try {
    await regenerateListItems(
      user.familyId, id, list.startDate, list.endDate, body.language || "de"
    );
  } catch (e) {
    console.error("[shopping] refresh AI failed:", e);
    return apiError("ai_aggregation_failed", 502);
  }

  // Re-sort the whole list by category — manual and scanned items land in
  // the fallback category when they are added, this is where they get their real
  // Warengruppe. Best effort: a failure here must not undo the regeneration.
  let recategorized = 0;
  try {
    recategorized = await recategorizeListItems(id, user.familyId, body.language || "de");
  } catch (e) {
    console.error("[shopping] refresh recategorization failed:", e);
  }

  return NextResponse.json({ ok: true, recategorized });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return apiError("invalid_input", 400);

  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return apiError("not_found", 400);

  await prisma.shoppingItem.deleteMany({ where: { shoppingListId: id } });
  await prisma.shoppingList.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
