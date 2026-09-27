import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { generateRecipe } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  if (!(await checkRateLimit(user.id, "ai_generate", 60_000, 10))) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();

  try {
    const recipe = await generateRecipe({
      cuisine: typeof body.cuisine === "string" ? body.cuisine : undefined,
      preferences: typeof body.preferences === "string" ? body.preferences : undefined,
      pantryIngredients: Array.isArray(body.pantryIngredients) ? body.pantryIngredients : undefined,
      language: user.locale || "de",
    });
    return NextResponse.json(recipe);
  } catch (err) {
    console.error("AI generate error:", err);
    return NextResponse.json({ error: "Failed to generate recipe" }, { status: 500 });
  }
}
