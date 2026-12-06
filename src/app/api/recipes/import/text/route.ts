import { NextRequest, NextResponse } from "next/server";
import { importError } from "@/lib/import-errors";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const schema = z.object({ text: z.string().min(20).max(20000) });

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  // max 5 requests per minute (opus extraction is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_text", 60_000, 5))) {
    return importError("rate_limited", 429);
  }

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return importError("invalid_text", 400);

  try {
    const { extractRecipesWithAI } = await import("@/lib/ai");
    const { classifyComponentsForRecipes } = await import("@/lib/component-classification");
    const recipes = await extractRecipesWithAI(parsed.data.text, user.locale || "de");

    // Titel deutet auf mehrere Komponenten: Zutaten und Schritte aufteilen.
    await classifyComponentsForRecipes(recipes);

    return NextResponse.json({ recipes });
  } catch (err) {
    console.error("[import/text] failed:", err);
    return importError("text_failed", 502);
  }
}
