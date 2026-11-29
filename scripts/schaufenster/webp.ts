/**
 * Screenshots als WebP speichern: PNG der Oberfläche waren zusammen etwa 13 MB, WebP mit
 * Qualität 90 hält Text und Kanten scharf und ist deutlich kleiner.
 * Als Befehl: npx tsx scripts/schaufenster/webp.ts <eingabe.png> <ausgabe.webp>
 */
import sharp from "sharp";

export const WEBP_QUALITAET = 90;

export async function alsWebp(png: Buffer | string, ziel: string): Promise<void> {
  await sharp(png).webp({ quality: WEBP_QUALITAET, effort: 6 }).toFile(ziel);
}

if (process.argv[1] && /webp\.ts$/.test(process.argv[1])) {
  const [eingabe, ausgabe] = process.argv.slice(2);
  if (!eingabe || !ausgabe) {
    console.error("Aufruf: npx tsx scripts/schaufenster/webp.ts <eingabe.png> <ausgabe.webp>");
    process.exit(2);
  }
  alsWebp(eingabe, ausgabe).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
