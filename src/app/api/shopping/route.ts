import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { generateShoppingListSchema } from "@/lib/validators";
import { computeDynamicItems } from "@/lib/shopping";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const lists = await prisma.shoppingList.findMany({
    where: { familyId: user.familyId },
    include: {
      items: {
        where: { isManual: true },
        include: { ingredient: true },
        orderBy: { ingredient: { category: "asc" } },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // For each list, compute dynamic items from calendar and merge with manual items
  const result = await Promise.all(
    lists.map(async (list) => {
      const dynamicItems = await computeDynamicItems(
        user.familyId,
        list.startDate,
        list.endDate
      );

      const checkedSet = new Set<string>(
        Array.isArray(list.checkedIngredients)
          ? (list.checkedIngredients as string[])
          : []
      );

      // Build dynamic items in the same shape as ShoppingItem
      const dynamicShaped = dynamicItems.map((item) => ({
        id: `dyn-${item.ingredientId}`,
        amount: String(item.amount),
        unit: item.unit,
        checked: checkedSet.has(item.ingredientId),
        isDynamic: true,
        ingredient: {
          id: item.ingredientId,
          name: item.name,
          category: item.category,
        },
      }));

      // Manual items keep their DB shape
      const manualShaped = list.items.map((item) => ({
        id: item.id,
        amount: String(item.amount),
        unit: item.unit,
        checked: item.checked,
        isDynamic: false,
        ingredient: {
          id: item.ingredient.id,
          name: item.ingredient.name,
          category: item.ingredient.category,
        },
      }));

      // Merge: dynamic first, then manual (excluding manual items whose ingredient already appears dynamically)
      const dynamicIngredientIds = new Set(dynamicItems.map((i) => i.ingredientId));
      const uniqueManual = manualShaped.filter(
        (m) => !dynamicIngredientIds.has(m.ingredient.id)
      );

      return {
        id: list.id,
        name: list.name,
        startDate: list.startDate,
        endDate: list.endDate,
        items: [...dynamicShaped, ...uniqueManual],
      };
    })
  );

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

  // Create just the list shell — items are computed dynamically on GET
  const list = await prisma.shoppingList.create({
    data: {
      name: parsed.data.name,
      startDate: new Date(parsed.data.startDate),
      endDate: new Date(parsed.data.endDate),
      familyId: user.familyId,
    },
  });

  return NextResponse.json(list, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("Missing id");

  // Verify the list belongs to this family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return badRequest("List not found");

  // Delete items first, then the list
  await prisma.shoppingItem.deleteMany({ where: { shoppingListId: id } });
  await prisma.shoppingList.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
