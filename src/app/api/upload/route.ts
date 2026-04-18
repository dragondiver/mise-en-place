import { NextRequest, NextResponse } from "next/server";
import { requireAuth, badRequest } from "@/lib/auth-helpers";
import { getUploadUrl } from "@/lib/r2";
import { randomUUID } from "crypto";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedType = (typeof ALLOWED_TYPES)[number];

export async function POST(request: NextRequest) {
  const user = await requireAuth();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json() as { contentType?: unknown };
  const { contentType } = body;

  if (!contentType || !ALLOWED_TYPES.includes(contentType as AllowedType)) {
    return badRequest("Only JPG, PNG, WebP allowed");
  }

  const ext = (contentType as string).split("/")[1].replace("jpeg", "jpg");
  const key = `recipes/${randomUUID()}.${ext}`;

  const { signedUrl, publicUrl } = await getUploadUrl(key, contentType as string);

  return NextResponse.json({ signedUrl, publicUrl });
}
