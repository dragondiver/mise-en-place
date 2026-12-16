import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { webUpdateRecipeSchema } from "@/lib/validators";
import { INGREDIENT_ORDER } from "@/lib/ingredient-order";
import { deleteRecipe, updateRecipe } from "@/lib/recipes";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  // Eigener Include-Shape statt des gemeinsamen aus lib/recipes: die
  // Detailseite braucht zusaetzlich Favoriten, Ersteller und Notizen, die
  // Telefon und MCP nicht interessieren.
  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true }, orderBy: INGREDIENT_ORDER },
      favorites: { where: { userId: user.id } },
      createdBy: { select: { name: true } },
      notes: {
        include: { user: { select: { name: true } } },
        orderBy: { createdAt: "desc" as const },
      },
    },
  });

  if (!recipe) {
    return apiError("not_found", 404);
  }

  return NextResponse.json(recipe);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = webUpdateRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  // Teil-Update-Semantik und Familien-Scope stecken in updateRecipe. Die
  // Naehrwerte werden hier abgewartet, damit sie in der Antwort stehen —
  // die Ansicht zeigt sie unmittelbar nach dem Speichern an.
  const recipe = await updateRecipe(
    id,
    parsed.data,
    Object.keys(body as Record<string, unknown>),
    { userId: user.id, familyId: user.familyId },
    { awaitNutrition: true }
  );
  if (!recipe) {
    return apiError("not_found", 404);
  }

  return NextResponse.json(recipe);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  // confirm: true — im Browser hat der Nutzer den Dialog schon gesehen und
  // sieht den Kalender ohnehin. Den Nachfrage-Guard braucht der Weg ueber
  // MCP, wo niemand hinschaut.
  const result = await deleteRecipe(id, { userId: user.id, familyId: user.familyId }, { confirm: true });
  if (!result.ok) return apiError("not_found", 404);
  return NextResponse.json({ ok: true });
}
