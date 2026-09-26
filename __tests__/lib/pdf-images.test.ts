import { describe, it, expect } from "vitest";
import { extractFirstImageFromPdf } from "@/lib/pdf-images";

describe("extractFirstImageFromPdf", () => {
  it("returns null for an empty buffer", async () => {
    const result = await extractFirstImageFromPdf(new ArrayBuffer(0));
    expect(result).toBeNull();
  });

  it("returns null for a text-only PDF (no embedded images)", async () => {
    const minimalPdf = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Contents 4 0 R/Resources<<>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 12 Tf 100 700 Td (Hello World) Tj ET
endstream
endobj
xref
0 5
0000000000 65535 f
0000000009 00000 n
0000000058 00000 n
0000000115 00000 n
0000000274 00000 n
trailer<</Size 5/Root 1 0 R>>
startxref
370
%%EOF`;
    const encoder = new TextEncoder();
    const buf = encoder.encode(minimalPdf).buffer as ArrayBuffer;
    const result = await extractFirstImageFromPdf(buf);
    expect(result).toBeNull();
  });

  it("leaves the caller's buffer intact (pdfjs detaches what it is given)", async () => {
    const buf = new TextEncoder().encode("%PDF-1.4\n%%EOF").buffer as ArrayBuffer;
    const length = buf.byteLength;
    await extractFirstImageFromPdf(buf);
    expect(buf.byteLength).toBe(length);
  });
});
