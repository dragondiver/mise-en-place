import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";
import { scanRecipeFromImage } from "@/lib/ai";

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(userId);
  if (!entry || entry.resetAt < now) {
    rateLimitMap.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 5) return false; // Lower limit for vision (more expensive)
  entry.count++;
  return true;
}

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedMediaType = (typeof ALLOWED_TYPES)[number];

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  if (!checkRateLimit(user.id)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();

  if (!body.image || typeof body.image !== "string") {
    return badRequest("image is required");
  }
  if (!body.mediaType || !(ALLOWED_TYPES as readonly string[]).includes(body.mediaType)) {
    return badRequest("mediaType must be image/jpeg, image/png, or image/webp");
  }
  // ~7MB base64 ≈ 5MB binary
  if (body.image.length > 7_000_000) {
    return badRequest("Image too large (max 5MB)");
  }

  try {
    const recipe = await scanRecipeFromImage(
      body.image,
      body.mediaType as AllowedMediaType,
      user.locale || "de"
    );
    return NextResponse.json(recipe);
  } catch (err) {
    console.error("AI scan error:", err);
    return NextResponse.json({ error: "Failed to extract recipe from image" }, { status: 500 });
  }
}
