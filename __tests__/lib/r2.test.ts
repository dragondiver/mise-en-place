// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";

// Issue #91: a presigned PUT has no size range, so the upload limit only
// holds if the exact Content-Length is part of the signature.
describe("getUploadUrl", () => {
  beforeAll(() => {
    process.env.R2_ACCOUNT_ID = "acc";
    process.env.R2_ACCESS_KEY_ID = "key";
    process.env.R2_SECRET_ACCESS_KEY = "secret";
    process.env.R2_BUCKET_NAME = "bucket";
    process.env.R2_PUBLIC_URL = "https://pub.example";
  });

  it("signs content-length into the upload URL", async () => {
    const { getUploadUrl } = await import("@/lib/r2");
    const { signedUrl, publicUrl } = await getUploadUrl("recipes/x.jpg", "image/jpeg", 1234);

    const signedHeaders = new URL(signedUrl).searchParams.get("X-Amz-SignedHeaders");
    expect(signedHeaders?.split(";")).toContain("content-length");
    expect(publicUrl).toBe("https://pub.example/recipes/x.jpg");
  });
});
