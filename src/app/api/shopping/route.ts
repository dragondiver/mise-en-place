import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { generateShoppingListSchema } from "@/lib/validators";
import { generateItemsForList, recategorizeListItems } from "@/lib/shopping";
import { mergeListItems } from "@/lib/shopping-merge";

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

  const body = await request.json();
  const parsed = generateShoppingListSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);

  // Collect all unchecked manual items from the current list (if any)
  // plus what was added by hand onto Wochenplan rows (manualAmount)
  const currentList = await prisma.shoppingList.findFirst({
    where: { familyId: user.familyId },
    include: {
      items: {
        where: { checked: false, OR: [{ isManual: true }, { manualAmount: { gt: 0 } }] },
        select: { ingredientId: true, amount: true, manualAmount: true, unit: true, isManual: true },
      },
    },
  });
  const manualItemsToKeep = (currentList?.items ?? []).map((item) => ({
    ingredientId: item.ingredientId,
    amount: item.isManual ? item.amount : item.manualAmount,
    unit: item.unit,
  }));

  // Enforce one list per family — delete all existing lists (items cascade) in a transaction
  const list = await prisma.$transaction(async (tx) => {
    await tx.shoppingList.deleteMany({ where: { familyId: user.familyId } });
    return tx.shoppingList.create({
      data: {
        name: parsed.data.name,
        startDate,
        endDate,
        familyId: user.familyId,
      },
    });
  });

  // Generate AI-aggregated items
  await generateItemsForList(
    user.familyId,
    list.id,
    startDate,
    endDate,
    body.language || "de"
  );

  // Re-insert the carried-over manual items into the new list
  if (manualItemsToKeep.length > 0) {
    await prisma.shoppingItem.createMany({
      data: manualItemsToKeep.map((item) => ({
        shoppingListId: list.id,
        ingredientId: item.ingredientId,
        amount: item.amount,
        unit: item.unit,
        isManual: true,
      })),
    });
  }

  await mergeListItems(list.id);

  return NextResponse.json(list, { status: 201 });
}

// Refresh an existing list — re-run AI aggregation and re-sort all items by category
export async function PATCH(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("Missing id");

  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return badRequest("List not found");

  const body = await request.json().catch(() => ({})) as { language?: string };

  // Collect old non-manual items before regeneration. What was added by hand
  // onto an open one (manualAmount) is carried over to the regenerated list.
  const oldItems = await prisma.shoppingItem.findMany({
    where: { shoppingListId: id, isManual: false },
    include: { ingredient: { select: { name: true } } },
  });
  const oldItemIds = oldItems.map((i) => i.id);
  const manualExtras = oldItems
    .filter((i) => !i.checked && Number(i.manualAmount) > 0)
    .map((i) => ({
      ingredientId: i.ingredientId,
      name: i.ingredient.name,
      unit: i.unit,
      amount: Number(i.manualAmount),
    }));

  // Generate new items (creates new rows)
  try {
    await generateItemsForList(
      user.familyId, id, list.startDate, list.endDate, body.language || "de"
    );
  } catch (e) {
    console.error("[shopping] refresh AI failed:", e);
    return NextResponse.json({ error: "AI aggregation failed" }, { status: 502 });
  }

  // AI succeeded — delete the old items (new ones have different IDs)
  if (oldItemIds.length > 0) {
    await prisma.shoppingItem.deleteMany({
      where: { id: { in: oldItemIds } },
    });
  }

  // One row per ingredient and unit: hand-added rows (app or agent) and
  // singular/plural variants are folded into the regenerated Wochenplan rows.
  await mergeListItems(id, manualExtras);

  // Re-sort the whole list by category — manual and scanned items land in
  // "Sonstiges" when they are added, this is where they get their real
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
  if (!id) return badRequest("Missing id");

  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return badRequest("List not found");

  await prisma.shoppingItem.deleteMany({ where: { shoppingListId: id } });
  await prisma.shoppingList.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
