import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";
import { translateRecipe, type ScrapedRecipeResult } from "@/lib/ai";

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !body.recipe || typeof body.recipe !== "object") {
    return badRequest("recipe object required");
  }

  try {
    const translated = await translateRecipe(body.recipe as ScrapedRecipeResult, user.locale || "de");
    return NextResponse.json({ recipe: translated });
  } catch (err) {
    console.error("[translate] failed:", err);
    return NextResponse.json({ error: "Translation failed" }, { status: 500 });
  }
}
