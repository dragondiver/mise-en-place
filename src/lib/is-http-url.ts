/** Nur solche Adressen werden zum Link; `sourceUrl` darf auch Freitext sein (#401). */
export function isHttpUrl(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
