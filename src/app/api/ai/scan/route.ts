import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";
import { scanRecipeFromImage } from "@/lib/ai";
import { prisma } from "@/lib/prisma";

const RATE_LIMIT_ACTION = "ai_scan";
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = 5; // max 5 requests per window (vision is expensive)

async function checkRateLimit(userId: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS);
  const count = await prisma.rateLimitLog.count({
    where: {
      userId,
      action: RATE_LIMIT_ACTION,
      createdAt: { gte: windowStart },
    },
  });
  if (count >= RATE_LIMIT_MAX) return false;
  await prisma.rateLimitLog.create({
    data: { userId, action: RATE_LIMIT_ACTION },
  });
  return true;
}

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedMediaType = (typeof ALLOWED_TYPES)[number];

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  if (!(await checkRateLimit(user.id))) {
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
