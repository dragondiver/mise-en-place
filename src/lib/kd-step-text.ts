/**
 * Schrift und Teilung für den Schritttext der Koch-Ansicht. Reine Entscheidungen;
 * gemessen wird im Browser, die Funktionen bekommen das Ergebnis als Prädikat.
 */

/** Kleinste Schrift, bei der ein Schritt noch gelesen wird (px). */
export const STEP_MIN_SIZE = 24;
const STEP_SIZE_STEP = 2;

/** Startgröße nach Länge: die drei Stufen 46, 38 und 32 px. */
export function startSize(text: string): number {
  if (text.length > 260) return 32;
  if (text.length > 170) return 38;
  return 46;
}

/** Größen, die der Reihe nach probiert werden: von der Startgröße in 2-px-Schritten bis STEP_MIN_SIZE. */
export function sizeCandidates(text: string): number[] {
  const out: number[] = [];
  for (let s = startSize(text); s > STEP_MIN_SIZE; s -= STEP_SIZE_STEP) out.push(s);
  out.push(STEP_MIN_SIZE);
  return out;
}

/**
 * Teilt einen Text, der auch in der kleinsten Schrift nicht in den Kasten passt, an
 * Wortgrenzen in Seiten. Jede Seite außer der letzten endet mit "…", jede Seite nach
 * der ersten beginnt mit "… ". `fits(seite)` sagt, ob der Text samt Zeichen in den
 * Kasten passt (im Browser gemessen). Eine Seite hat mindestens ein Wort, damit es
 * nie endlos läuft.
 */
export function paginate(text: string, fits: (page: string) => boolean): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [text];
  const pages: string[] = [];
  let from = 0;
  while (from < words.length) {
    const lead = from > 0 ? "… " : "";
    const build = (n: number) => lead + words.slice(from, from + n).join(" ");
    const rest = words.length - from;
    if (fits(build(rest))) {
      pages.push(build(rest));
      break;
    }
    // Das letzte Wort steht allein: Es bekommt seine Seite ohne "…" (die letzte Seite endet nie damit;
    // ein überlanges Wort bricht per CSS um).
    if (rest === 1) {
      pages.push(build(1));
      break;
    }
    // Größtes n, für das die Seite samt "…" passt (die Passung nimmt mit n nur ab).
    let lo = 1;
    let hi = rest - 1;
    let best = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (fits(build(mid) + " …")) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    pages.push(build(best) + " …");
    from += best;
  }
  return pages;
}
