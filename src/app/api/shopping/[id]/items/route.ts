import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { checkItemSchema } from "@/lib/validators";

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
