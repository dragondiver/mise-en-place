/**
 * Zutatenmenge als Text: höchstens zwei Nachkommastellen, keine Nullen am Ende.
 * No thousands separator: the amount field would read "1.000" as 1 (#411).
 */
export function formatAmount(value: number, locale: string): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false });
}
