import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readWebJsonBody } from "@/lib/json-body";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";

type Ctx = { params: Promise<{ id: string }> };

// Korrigiert den Einkaufsnamen einer Zuordnung. Ab dann gilt sie als von Hand
// gesetzt und wird vom Modell nie wieder überschrieben (#370). Die gespeicherte
// Kategorie entfällt: sie gehörte zum alten Namen, die der Zutat bleibt stehen.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const name = parsedBody.body.shoppingName;
  if (typeof name !== "string" || name.trim().length === 0 || name.trim().length > 200) {
    return invalidInput({ shoppingName: ["must be a non-empty string (max 200 chars)"] });
  }

  // familyId in der Bedingung: eine fremde Zuordnung gibt es für diese Familie nicht.
  const { count } = await prisma.ingredientMapping.updateMany({
    where: { id, familyId: user.familyId },
    data: { shoppingName: name.trim(), category: null, source: "manual" },
  });
  if (count === 0) return apiError("not_found", 404);

  const row = await prisma.ingredientMapping.findFirst({
    where: { id, familyId: user.familyId },
    select: { id: true, rawName: true, shoppingName: true, handling: true, part: true, source: true },
  });
  return NextResponse.json(row);
}

// Löscht die Zuordnung; das nächste Aktualisieren ordnet den Rohnamen neu zu.
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const { count } = await prisma.ingredientMapping.deleteMany({
    where: { id, familyId: user.familyId },
  });
  if (count === 0) return apiError("not_found", 404);
  return NextResponse.json({ ok: true });
}
