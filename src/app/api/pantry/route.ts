import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest, unauthorized } from "@/lib/auth-helpers";
import { createPantryItemSchema } from "@/lib/validators";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const items = await prisma.pantryItem.findMany({
    where: { familyId: user.familyId },
    include: { ingredient: true },
    orderBy: [{ ingredient: { category: "asc" } }, { ingredient: { name: "asc" } }],
  });

  return NextResponse.json(items);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = createPantryItemSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const ingredientName = parsed.data.ingredientName.trim().toLowerCase();

  const [, item] = await prisma.$transaction(async (tx) => {
    const ing = await tx.ingredient.upsert({
      where: { name: ingredientName },
      update: {},
      create: { name: ingredientName, category: parsed.data.category },
    });

    const pantryItem = await tx.pantryItem.upsert({
      where: {
        familyId_ingredientId: {
          familyId: user.familyId,
          ingredientId: ing.id,
        },
      },
      update: { amount: parsed.data.amount ?? null, unit: parsed.data.unit ?? null },
      create: {
        familyId: user.familyId,
        ingredientId: ing.id,
        amount: parsed.data.amount ?? null,
        unit: parsed.data.unit ?? null,
      },
      include: { ingredient: true },
    });

    return [ing, pantryItem];
  });

  return NextResponse.json(item, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");

  const { count } = await prisma.pantryItem.deleteMany({
    where: { id, familyId: user.familyId },
  });
  if (count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
