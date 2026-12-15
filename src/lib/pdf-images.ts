import { createHash } from "crypto";
import sharp from "sharp";

// Wie lange auf ein einzelnes Bildobjekt gewartet wird. pdfjs schickt große
// Bilder erst nach getOperatorList() aus dem Worker herüber; bei echten
// Fotos ist das Objekt direkt danach oft noch nicht aufgelöst (#104).
const OBJECT_TIMEOUT_MS = 5_000;

// Höchstzahl Kandidaten pro PDF; mehr passt nicht sinnvoll auf die Vorschaukarte.
export const MAX_PDF_IMAGES = 6;
// Kleinere Bilder (Icons, Trennlinien, Logos) sind keine Rezeptfotos.
// Beide Seiten müssen mindestens so lang sein.
export const MIN_PDF_IMAGE_SIZE = 100;

// Werte von pdfjs' ImageKind.
const GRAYSCALE_1BPP = 1;
const RGB_24BPP = 2;
const RGBA_32BPP = 3;

interface PdfImageData {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: unknown;
}

interface PdfObjects {
  get(name: string, callback: (data: unknown) => void): void;
}

/**
 * Wartet auf ein Objekt aus page.objs bzw. page.commonObjs. Ein synchrones
 * get() wirft, solange der Worker das Bild noch nicht geliefert hat.
 */
function waitForObject(objs: PdfObjects, name: string, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      objs.get(name, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/**
 * Kodiert die rohen Pixel, die pdfjs liefert, als JPEG. Gibt null zurück,
 * wenn das Format unbekannt ist oder pdfjs ein ImageBitmap statt
 * Pixeldaten geliefert hat.
 */
async function encodeAsJpeg(img: PdfImageData): Promise<Buffer | null> {
  const { width, height, kind, data } = img;
  if (!data) return null;

  let pixels: Buffer;
  let channels: 1 | 3 | 4;
  switch (kind) {
    case GRAYSCALE_1BPP: {
      // Ein Bit pro Pixel, Zeilen auf volle Bytes aufgefüllt; gesetztes Bit = weiß.
      const rowBytes = Math.ceil(width / 8);
      if (data.length < rowBytes * height) return null;
      pixels = Buffer.alloc(width * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const byte = data[y * rowBytes + (x >> 3)];
          pixels[y * width + x] = byte & (0x80 >> (x & 7)) ? 255 : 0;
        }
      }
      channels = 1;
      break;
    }
    case RGB_24BPP:
      channels = 3;
      pixels = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      break;
    case RGBA_32BPP:
      channels = 4;
      pixels = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      break;
    default:
      return null;
  }
  if (pixels.length < width * height * channels) return null;

  return sharp(pixels, { raw: { width, height, channels } })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
}

/**
 * Liefert bis zu MAX_PDF_IMAGES Bilder aus dem PDF als JPEG, in der Reihenfolge
 * ihres Auftretens. Ein Bildobjekt, das mehrfach gezeichnet wird (Logo auf
 * jeder Seite), zählt nur einmal. Bilder unter MIN_PDF_IMAGE_SIZE auf einer
 * der beiden Seiten fallen heraus.
 */
export async function extractImagesFromPdf(buffer: ArrayBuffer): Promise<Buffer[]> {
  if (buffer.byteLength === 0) return [];

  const found: Buffer[] = [];
  try {
    // Dieselbe pdfjs-Instanz wie der Textauszug in der Route. unpdf setzt
    // beim Laden globalThis.pdfjsWorker auf seinen eigenen Worker; ein
    // zweites pdfjs (etwa pdfjs-dist) greift diesen Worker auf und scheitert
    // dann an „API version … does not match the Worker version …“ (#104).
    const { getDocumentProxy, getResolvedPDFJS } = await import("unpdf");
    const { OPS } = await getResolvedPDFJS();

    // Kopie: pdfjs löst den übergebenen Buffer ab, der Aufrufer braucht
    // seinen aber noch (er lädt das PDF danach hoch).
    const pdf = await getDocumentProxy(new Uint8Array(buffer.slice(0)));
    try {
      const seen = new Set<string>();
      // pdfjs benennt ein Bild, das auf mehreren Seiten steht, erst ab der
      // zweiten Seite als g_-Objekt; auf der ersten heißt es noch img_p0_…
      // Der Name allein erkennt das Logo dort nicht als Doppeltes, darum
      // zusätzlich ein Hash über das kodierte Ergebnis.
      const seenContent = new Set<string>();
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const opList = await page.getOperatorList();

        for (let i = 0; i < opList.fnArray.length; i++) {
          if (opList.fnArray[i] !== OPS.paintImageXObject) continue;

          const imageName = opList.argsArray[i][0] as string;
          if (seen.has(imageName)) continue;
          seen.add(imageName);

          // Seitenübergreifend geteilte Bilder liegen in commonObjs (Präfix g_).
          const objs = (imageName.startsWith("g_") ? page.commonObjs : page.objs) as unknown as PdfObjects;
          const img = (await waitForObject(objs, imageName, OBJECT_TIMEOUT_MS)) as PdfImageData | null;
          if (!img || img.width < MIN_PDF_IMAGE_SIZE || img.height < MIN_PDF_IMAGE_SIZE) continue;

          const jpeg = await encodeAsJpeg(img).catch(() => null);
          if (jpeg) {
            const hash = createHash("sha1").update(jpeg).digest("hex");
            if (seenContent.has(hash)) continue;
            seenContent.add(hash);
            found.push(jpeg);
            if (found.length >= MAX_PDF_IMAGES) return found;
          }
        }
      }
      return found;
    } finally {
      // Worker-Ressourcen freigeben; ein Fehler dabei ändert am Ergebnis nichts.
      await pdf.loadingTask.destroy().catch(() => {});
    }
  } catch {
    return found;
  }
}
