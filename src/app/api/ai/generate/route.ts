import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { generateRecipe } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

/** Obergrenze für `preferences`: länger geht nicht in den Prompt, der Rest wird abgeschnitten (#338). */
const PREFERENCES_MAX = 500;

/** Obergrenzen für `pantryIngredients`: höchstens 50 Einträge mit je höchstens 60 Zeichen (#356). */
const PANTRY_MAX_ITEMS = 50;
const PANTRY_ITEM_MAX = 60;

function sanitizePantry(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim().slice(0, PANTRY_ITEM_MAX))
    .filter((v) => v.length > 0)
    .slice(0, PANTRY_MAX_ITEMS);
}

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
      pantryIngredients: sanitizePantry(body.pantryIngredients),
      language: user.locale || "de",
    });
    return NextResponse.json(recipe);
  } catch (err) {
    console.error("AI generate error:", err);
    return apiError("generate_failed", 500);
  }
}
