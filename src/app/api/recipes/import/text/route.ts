import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorized, badRequest } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const schema = z.object({ text: z.string().min(20).max(20000) });

export async function POST(req: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  // max 5 requests per minute (opus extraction is expensive)
  if (!(await checkRateLimit(user.id, "recipes_import_text", 60_000, 5))) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return badRequest("text must be between 20 and 20000 characters");

  try {
    const { extractRecipesWithAI, classifyComponentsWithAI } = await import("@/lib/ai");
    const recipes = await extractRecipesWithAI(parsed.data.text, user.locale || "de");

    // Mirror the PDF route: split a dish into components when the title hints at it.
    await Promise.all(
      recipes
        .filter((r) => !r.components && r.ingredients.length >= 6 && /\s+mit\s+\S+\s+\S+|\s+&\s+|\s+\+\s+|\s+und\s+/i.test(r.title))
        .map(async (recipe) => {
          try {
            const classified = await classifyComponentsWithAI(recipe.title, recipe.ingredients, recipe.instructions);
            if (!classified) return;
            recipe.components = classified.map((c) => ({
              name: c.name,
              ingredients: c.ingredientIndices.map((i) => recipe.ingredients[i]).filter(Boolean),
              instructions: [],
            }));
          } catch (err) {
            console.error("[text] component classification failed:", err);
          }
        })
    );

    return NextResponse.json({ recipes });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Text konnte nicht verarbeitet werden";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
