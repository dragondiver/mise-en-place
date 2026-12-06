import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { extractShoppingItemsWithAI } from "@/lib/ai";
import { checkRateLimit } from "@/lib/rate-limit";

const scanSchema = z.object({
  imageBase64: z.string().min(1),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  language: z.string().optional().default("de"),
});

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  // max 5 requests per minute (vision is expensive)
  if (!(await checkRateLimit(user.id, "shopping_scan", 60_000, 5))) {
    return apiError("rate_limited", 429);
  }

  const body = await req.json().catch(() => null);
  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) return invalidInput(parsed.error.flatten().fieldErrors);

  try {
    const items = await extractShoppingItemsWithAI(
      parsed.data.imageBase64,
      parsed.data.mediaType,
      parsed.data.language
    );
    return NextResponse.json({ items });
  } catch (err) {
    console.error("Shopping scan error:", err);
    return apiError("scan_failed", 502);
  }
}
