/** Mindestbreite der Mengenspalte in der Koch-Ansicht (px). */
export const KOCH_AMOUNT_MIN = 92;
/** Mindestbreite der Mengenspalte in der Übersicht (px). */
export const UEBERSICHT_AMOUNT_MIN = 104;

/**
 * Gemeinsame Breite der Mengenspalte: Je Gruppe (eine Liste oder eine Spalte) bekommen alle
 * `<b>`-Mengen die Breite der längsten, mindestens `min` px. So stehen die Namen in einer Flucht,
 * und Menge und Name stoßen nie aneinander ("10 Stück" macht die Spalte breiter, nicht nur die Zeile).
 * `offsetWidth` ist in Layout-Pixeln, unabhängig von der Skalierung der Fläche.
 */
export function alignAmounts(groups: Element[], min: number) {
  for (const group of groups) {
    const amounts = Array.from(group.querySelectorAll<HTMLElement>("b"));
    if (amounts.length === 0) continue;
    for (const b of amounts) b.style.minWidth = "0px";
    const widest = Math.max(min, ...amounts.map((b) => b.offsetWidth));
    for (const b of amounts) b.style.minWidth = `${widest}px`;
  }
}
