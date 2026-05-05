import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";
import { extractShoppingItemsWithAI } from "@/lib/ai";

const scanSchema = z.object({
  imageBase64: z.string().min(1),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  language: z.string().optional().default("de"),
});

export async function POST(req: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => null);
  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "Invalid input");

  try {
    const items = await extractShoppingItemsWithAI(
      parsed.data.imageBase64,
      parsed.data.mediaType,
      parsed.data.language
    );
    return NextResponse.json({ items });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
