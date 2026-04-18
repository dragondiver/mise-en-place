import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { generateRecipe } from "@/lib/ai";

// Simple in-memory rate limit: max 10 calls per minute per user
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(userId);
  if (!entry || entry.resetAt < now) {
    rateLimitMap.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 10) return false;
  entry.count++;
  return true;
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  if (!checkRateLimit(user.id)) {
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
