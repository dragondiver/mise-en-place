import { NextRequest, NextResponse } from "next/server";
import { importError } from "@/lib/import-errors";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { translateRecipe, TranslationFailedError, type ScrapedRecipeResult } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // max 5 requests per minute (opus translation is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_translate", 60_000, 5))) {
    return importError("rate_limited", 429);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !body.recipe || typeof body.recipe !== "object") {
    return importError("invalid_recipe", 400);
  }

  try {
    const translated = await translateRecipe(body.recipe as ScrapedRecipeResult, user.locale || "de");
    return NextResponse.json({ recipe: translated });
  } catch (err) {
    console.error("[translate] failed:", err);
    if (err instanceof TranslationFailedError) {
      // Nicht als Erfolg melden: die Oberfläche zeigt "Übersetzung fehlgeschlagen" bei !res.ok.
      return importError("translation_failed", 502, { translated: false });
    }
    return importError("translation_failed", 500);
  }
}
