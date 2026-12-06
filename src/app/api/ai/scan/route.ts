import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import sharp from "sharp";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { scanRecipeFromImage } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // max 5 requests per minute (vision is expensive)
  if (!(await checkRateLimit(user.id, "ai_scan", 60_000, 5))) {
    return apiError("rate_limited", 429);
  }

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (!body.image || typeof body.image !== "string") {
    return invalidInput({ image: ["is required"] });
  }
  if (!body.mediaType || !(ALLOWED_TYPES as readonly string[]).includes(body.mediaType)) {
    return apiError("invalid_image_type", 400);
  }
  // ~7MB base64 ≈ 5MB binary
  if (body.image.length > 7_000_000) {
    return apiError("image_too_large", 400);
  }

  try {
    // Preprocess: respect EXIF orientation (phones photographed sideways),
    // normalize to JPEG, cap size to keep vision API responsive.
    const rawBuffer = Buffer.from(body.image, "base64");
    const processedBuffer = await sharp(rawBuffer)
      .rotate() // honors EXIF orientation tag
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    const processedBase64 = processedBuffer.toString("base64");

    const recipe = await scanRecipeFromImage(
      processedBase64,
      "image/jpeg",
      user.locale || "de"
    );
    return NextResponse.json(recipe);
  } catch (err) {
    console.error("AI scan error:", err);
    return apiError("scan_failed", 500);
  }
}
