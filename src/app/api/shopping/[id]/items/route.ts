import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";

const toggleItemSchema = z.object({
  itemId: z.string(),
  checked: z.boolean(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { id } = await params;
  const body = await request.json();
  const parsed = toggleItemSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { itemId, checked } = parsed.data;

  // Dynamic items have IDs like "dyn-<ingredientId>"
  if (itemId.startsWith("dyn-")) {
    const ingredientId = itemId.slice(4);
    const currentChecked = new Set<string>(
      Array.isArray(list.checkedIngredients)
        ? (list.checkedIngredients as string[])
        : []
    );

    if (checked) {
      currentChecked.add(ingredientId);
    } else {
      currentChecked.delete(ingredientId);
    }

    await prisma.shoppingList.update({
      where: { id },
      data: { checkedIngredients: [...currentChecked] },
    });

    return NextResponse.json({ ok: true });
  }

  // Manual item — update ShoppingItem directly
  const existingItem = await prisma.shoppingItem.findFirst({
    where: { id: itemId, shoppingListId: id },
  });
  if (!existingItem) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }

  const item = await prisma.shoppingItem.update({
    where: { id: itemId },
    data: { checked },
  });

  return NextResponse.json(item);
}

const addItemSchema = z.object({
  ingredientName: z.string().min(1),
  amount: z.number().positive(),
  unit: z.enum(["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"]),
  category: z.string().default("sonstiges"),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const body = await request.json();
  const parsed = addItemSchema.safeParse(body);
  if (!parsed.success) return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Upsert ingredient
  const ingredient = await prisma.ingredient.upsert({
    where: { name: parsed.data.ingredientName },
    update: {},
    create: { name: parsed.data.ingredientName, category: parsed.data.category },
  });

  // Create manual shopping item
  const item = await prisma.shoppingItem.create({
    data: {
      shoppingListId: id,
      ingredientId: ingredient.id,
      amount: parsed.data.amount,
      unit: parsed.data.unit,
      isManual: true,
    },
    include: { ingredient: true },
  });

  return NextResponse.json(item, { status: 201 });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const { searchParams } = new URL(request.url);
  const itemId = searchParams.get("itemId");
  if (!itemId) return badRequest("itemId required");

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Dynamic items: remove from checkedIngredients if present
  if (itemId.startsWith("dyn-")) {
    // Can't delete dynamic items — they come from the calendar
    return NextResponse.json(
      { error: "Dynamic items cannot be deleted. Remove the recipe from the calendar instead." },
      { status: 400 }
    );
  }

  const { count } = await prisma.shoppingItem.deleteMany({
    where: { id: itemId, shoppingListId: id },
  });

  if (count === 0) return NextResponse.json({ error: "Item not found" }, { status: 404 });

  return NextResponse.json({ ok: true });
}
