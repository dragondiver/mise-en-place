import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";
import { translateRecipe, TranslationFailedError, type ScrapedRecipeResult } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // max 5 requests per minute (opus translation is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_translate", 60_000, 5))) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !body.recipe || typeof body.recipe !== "object") {
    return badRequest("recipe object required");
  }

  try {
    const translated = await translateRecipe(body.recipe as ScrapedRecipeResult, user.locale || "de");
    return NextResponse.json({ recipe: translated });
  } catch (err) {
    console.error("[translate] failed:", err);
    if (err instanceof TranslationFailedError) {
      // Nicht als Erfolg melden: die Oberfläche zeigt "Übersetzung fehlgeschlagen" bei !res.ok.
      return NextResponse.json({ error: "Translation failed", translated: false }, { status: 502 });
    }
    return NextResponse.json({ error: "Translation failed" }, { status: 500 });
  }
}
