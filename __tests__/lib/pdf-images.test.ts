// @vitest-environment node
// Läuft serverseitig (Route-Handler), also auch hier unter Node statt jsdom.
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { extractFirstImageFromPdf } from "@/lib/pdf-images";

/**
 * Baut ein einseitiges PDF, dessen Seite genau ein Bild-XObject zeichnet.
 * `extraObjects` werden ab Objektnummer 6 angehängt (etwa eine SMask).
 */
function buildPdfWithImage(
  width: number,
  height: number,
  imageDict: string,
  imageStream: Buffer,
  extraObjects: Buffer[] = [],
): ArrayBuffer {
  const content = `q ${width} 0 0 ${height} 50 50 cm /Im1 Do Q`;
  const objects: Buffer[] = [
    Buffer.from("<</Type/Catalog/Pages 2 0 R>>"),
    Buffer.from("<</Type/Pages/Kids[3 0 R]/Count 1>>"),
    Buffer.from(
      `<</Type/Page/MediaBox[0 0 ${width + 100} ${height + 100}]/Parent 2 0 R/Contents 4 0 R` +
        `/Resources<</XObject<</Im1 5 0 R>>>>>>`,
    ),
    Buffer.from(`<</Length ${content.length}>>\nstream\n${content}\nendstream`),
    Buffer.concat([
      Buffer.from(
        `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}${imageDict}/Length ${imageStream.length}>>\nstream\n`,
      ),
      imageStream,
      Buffer.from("\nendstream"),
    ]),
    ...extraObjects,
  ];

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  let offset = parts[0].length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(offset);
    const obj = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from("\nendobj\n")]);
    parts.push(obj);
    offset += obj.length;
  });
  const xref =
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(Buffer.from(xref));

  const pdf = Buffer.concat(parts);
  return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
}

/** Ein Muster mit viel Struktur, damit es sich wie ein Foto komprimiert. */
function rgbPattern(width: number, height: number): Buffer {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919 + Math.floor(i / 3) * 31) & 0xff;
  return raw;
}

async function jpegPdf(width: number, height: number): Promise<ArrayBuffer> {
  const jpeg = await sharp(rgbPattern(width, height), { raw: { width, height, channels: 3 } })
    .jpeg()
    .toBuffer();
  return buildPdfWithImage(width, height, "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode", jpeg);
}

async function expectJpeg(result: Buffer | null, width: number, height: number) {
  expect(result).not.toBeNull();
  expect(result!.subarray(0, 2).toString("hex")).toBe("ffd8");
  const meta = await sharp(result!).metadata();
  expect(meta.format).toBe("jpeg");
  expect(meta.width).toBe(width);
  expect(meta.height).toBe(height);
}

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

  it("returns a real JPEG for an embedded DCTDecode photo (#104)", async () => {
    const pdf = await jpegPdf(500, 400);
    const length = pdf.byteLength;
    const result = await extractFirstImageFromPdf(pdf);
    await expectJpeg(result, 500, 400);
    expect(pdf.byteLength).toBe(length);
  });

  it("still finds the image after unpdf has loaded its own pdfjs worker (route order)", async () => {
    // Die Route zieht den Text vorher mit unpdf; das setzt einen globalen
    // Worker, an dem ein zweites pdfjs mit anderer Version scheitert.
    const pdf = await jpegPdf(200, 150);
    const { getDocumentProxy, extractText } = await import("unpdf");
    await extractText(await getDocumentProxy(new Uint8Array(pdf.slice(0))), { mergePages: true });

    await expectJpeg(await extractFirstImageFromPdf(pdf), 200, 150);
  });

  it("encodes an image with an alpha mask (RGBA) as JPEG", async () => {
    const width = 80;
    const height = 60;
    const mask = Buffer.alloc(width * height, 0x80);
    const pdf = buildPdfWithImage(
      width,
      height,
      "/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask 6 0 R",
      rgbPattern(width, height),
      [
        Buffer.concat([
          Buffer.from(
            `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceGray` +
              `/BitsPerComponent 8/Length ${mask.length}>>\nstream\n`,
          ),
          mask,
          Buffer.from("\nendstream"),
        ]),
      ],
    );
    await expectJpeg(await extractFirstImageFromPdf(pdf), width, height);
  });

  it("encodes a 1-bit grayscale image as JPEG", async () => {
    const width = 64;
    const height = 64;
    const rowBytes = width / 8;
    const bits = Buffer.alloc(rowBytes * height);
    // Linke Hälfte schwarz, rechte weiß.
    for (let y = 0; y < height; y++) bits.fill(0xff, y * rowBytes + rowBytes / 2, (y + 1) * rowBytes);
    const pdf = buildPdfWithImage(width, height, "/ColorSpace/DeviceGray/BitsPerComponent 1", bits);

    const result = await extractFirstImageFromPdf(pdf);
    await expectJpeg(result, width, height);
    const { data } = await sharp(result!).greyscale().raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeLessThan(64); // links oben schwarz
    expect(data[width - 1]).toBeGreaterThan(192); // rechts oben weiß
  });

  it("skips images that are 50×50 or smaller", async () => {
    const result = await extractFirstImageFromPdf(await jpegPdf(50, 50));
    expect(result).toBeNull();
  });
});
