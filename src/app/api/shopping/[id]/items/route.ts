import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { checkItemSchema } from "@/lib/validators";
import { addOrMergeItem } from "@/lib/shopping-merge";
import { UNITS } from "@/lib/units";
import { DEFAULT_CATEGORY } from "@/lib/categories";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { id } = await params;
  const body = await request.json();
  const parsed = checkItemSchema.safeParse(body);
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

  // Verify item belongs to this list
  const existingItem = await prisma.shoppingItem.findFirst({
    where: { id: parsed.data.itemId, shoppingListId: id },
  });
  if (!existingItem) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }

  const item = await prisma.shoppingItem.update({
    where: { id: parsed.data.itemId },
    data: { checked: parsed.data.checked },
  });

  return NextResponse.json(item);
}

const addItemSchema = z.object({
  ingredientName: z.string().min(1),
  amount: z.number().nonnegative(),
  unit: z.enum(UNITS),
  category: z.string().default(DEFAULT_CATEGORY),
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

  const item = await addOrMergeItem(id, {
    name: parsed.data.ingredientName,
    amount: parsed.data.amount,
    unit: parsed.data.unit,
    category: parsed.data.category,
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

  const { count } = await prisma.shoppingItem.deleteMany({
    where: { id: itemId, shoppingListId: id },
  });

  if (count === 0) return NextResponse.json({ error: "Item not found" }, { status: 404 });

  return NextResponse.json({ ok: true });
}
