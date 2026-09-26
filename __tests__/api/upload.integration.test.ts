import { describe, it, expect, vi, afterEach } from "vitest";
import { POST } from "@/app/api/upload/route";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "u1", email: "t@t.com", familyId: "f1", name: "T", locale: "de", role: "user" }),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  badRequest: (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 }),
}));

vi.mock("@/lib/r2", () => ({
  getUploadUrl: vi.fn().mockImplementation(async (key: string) => ({
    signedUrl: `https://r2.example/${key}?signed=1`,
    publicUrl: `https://pub.example/${key}`,
  })),
}));

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/upload", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  // Issue #91: the declared fileSize becomes the signed Content-Length, so
  // R2 itself rejects an upload whose real size differs from it.
  it("signs the upload URL for exactly the declared fileSize", async () => {
    const res = await POST(makeRequest({ contentType: "image/png", fileSize: 4096 }));
    expect(res.status).toBe(200);

    const { getUploadUrl } = await import("@/lib/r2");
    expect(vi.mocked(getUploadUrl)).toHaveBeenCalledWith(expect.stringMatching(/^recipes\/.+\.png$/), "image/png", 4096);
  });

  it.each([
    ["over 5 MB", 5 * 1024 * 1024 + 1],
    ["zero", 0],
    ["fractional", 1024.5],
    ["a string", "1024"],
  ])("rejects a fileSize that is %s", async (_label, fileSize) => {
    const res = await POST(makeRequest({ contentType: "image/jpeg", fileSize }));
    expect(res.status).toBe(400);

    const { getUploadUrl } = await import("@/lib/r2");
    expect(vi.mocked(getUploadUrl)).not.toHaveBeenCalled();
  });

  it("rejects a disallowed content type", async () => {
    const res = await POST(makeRequest({ contentType: "application/pdf", fileSize: 1024 }));
    expect(res.status).toBe(400);
  });
});
