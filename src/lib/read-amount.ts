// Client-safe: shared by the link import (recipe-scraper) and the import preview.

const FRACTIONS: Record<string, number> = {
  "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4,
  "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5, "⅙": 1 / 6, "⅚": 5 / 6,
  "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};

/**
 * The number an amount stands for, only where it has exactly one meaning: plain
 * numbers, a decimal comma or point, fractions. "2-3", "ca. 200", "200 g" or
 * "1.000" (a thousand or one?) give undefined, and the preview asks.
 */
export function readAmount(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text);

  const decimal = /^(\d*)[.,](\d+)$/.exec(text);
  if (decimal) {
    const [, whole, part] = decimal;
    if (part.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) return undefined;
    return Number(`${whole || 0}.${part}`);
  }

  const fraction = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (fraction) {
    const [, whole, top, bottom] = fraction;
    if (!Number(bottom) || (whole && Number(top) >= Number(bottom))) return undefined;
    return Number(whole ?? 0) + Number(top) / Number(bottom);
  }

  const sign = /^(\d*)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])$/.exec(text);
  return sign ? Number(sign[1]) + FRACTIONS[sign[2]] : undefined;
}
