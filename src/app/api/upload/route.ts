import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { getUploadUrl } from "@/lib/r2";
import { randomUUID } from "crypto";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedType = (typeof ALLOWED_TYPES)[number];

export async function POST(request: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body as { contentType?: unknown; fileSize?: unknown };
  const { contentType, fileSize } = body;

  if (!contentType || !ALLOWED_TYPES.includes(contentType as AllowedType)) {
    return apiError("invalid_image_type", 400);
  }

  const MAX_SIZE = 5 * 1024 * 1024; // 5MB
  // Integer because it becomes the signed Content-Length of the upload URL:
  // the browser must PUT exactly this many bytes, so the limit holds at R2.
  if (typeof fileSize !== "number" || !Number.isInteger(fileSize) || fileSize > MAX_SIZE || fileSize <= 0) {
    return apiError("invalid_file_size", 400);
  }

  const ext = (contentType as string).split("/")[1].replace("jpeg", "jpg");
  const key = `recipes/${randomUUID()}.${ext}`;

  const { signedUrl, publicUrl } = await getUploadUrl(key, contentType as string, fileSize);

  return NextResponse.json({ signedUrl, publicUrl });
}
