import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { z } from "zod";
import { apiError, invalidInput } from "@/lib/api-errors";

const createNoteSchema = z.object({
  text: z.string().min(1).max(2000),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  // Verify recipe belongs to family
  const recipe = await prisma.recipe.findFirst({ where: { id, familyId: user.familyId } });
  if (!recipe) return apiError("not_found", 404);

  const body = await request.json().catch(() => ({}));
  const parsed = createNoteSchema.safeParse(body);
  if (!parsed.success) return invalidInput(parsed.error.flatten().fieldErrors);

  const note = await prisma.recipeNote.create({
    data: { recipeId: id, userId: user.id, text: parsed.data.text },
    include: { user: { select: { name: true } } },
  });

  return NextResponse.json(note, { status: 201 });
}
