import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { checkItemSchema, RECIPE_LIMITS, ingredientCategorySchema } from "@/lib/validators";
import { addOrMergeItem } from "@/lib/shopping-merge";
import { UNITS } from "@/lib/units";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { id } = await params;
  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = checkItemSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) {
    return apiError("not_found", 404);
  }

  // Verify item belongs to this list
  const existingItem = await prisma.shoppingItem.findFirst({
    where: { id: parsed.data.itemId, shoppingListId: id },
  });
  if (!existingItem) {
    return apiError("not_found", 404);
  }

  const item = await prisma.shoppingItem.update({
    where: { id: parsed.data.itemId },
    data: { checked: parsed.data.checked },
  });

  return NextResponse.json(item);
}

const addItemSchema = z.object({
  ingredientName: z.string().trim().min(1).max(RECIPE_LIMITS.ingredientNameMax),
  amount: z.number().nonnegative(),
  unit: z.enum(UNITS),
  category: ingredientCategorySchema,
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = addItemSchema.safeParse(body);
  if (!parsed.success) return invalidInput(parsed.error.flatten().fieldErrors);

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return apiError("not_found", 404);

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
  if (!itemId) return apiError("invalid_input", 400);

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) return apiError("not_found", 404);

  const { count } = await prisma.shoppingItem.deleteMany({
    where: { id: itemId, shoppingListId: id },
  });

  if (count === 0) return apiError("not_found", 404);

  return NextResponse.json({ ok: true });
}
