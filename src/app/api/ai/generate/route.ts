import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { generateRecipe } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

/** Obergrenze für `preferences`: länger geht nicht in den Prompt, der Rest wird abgeschnitten (#338). */
const PREFERENCES_MAX = 500;

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  if (!(await checkRateLimit(user.id, "ai_generate", 60_000, 10))) {
    return apiError("rate_limited", 429);
  }

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  try {
    const recipe = await generateRecipe({
      cuisine: typeof body.cuisine === "string" ? body.cuisine : undefined,
      preferences:
        typeof body.preferences === "string" ? body.preferences.slice(0, PREFERENCES_MAX) : undefined,
      pantryIngredients: Array.isArray(body.pantryIngredients) ? body.pantryIngredients : undefined,
      language: user.locale || "de",
    });
    return NextResponse.json(recipe);
  } catch (err) {
    console.error("AI generate error:", err);
    return apiError("generate_failed", 500);
  }
}
