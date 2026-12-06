import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { findSimilarRecipes } from "@/lib/recipes";

/** „Ähnlich wie dieses Rezept“ (#158): gemeinsame Hauptzutaten, der Code rechnet. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();
  const { id } = await params;

  const similar = await findSimilarRecipes(id, user.familyId);
  if (!similar) return apiError("not_found", 404);
  return NextResponse.json(similar);
}
