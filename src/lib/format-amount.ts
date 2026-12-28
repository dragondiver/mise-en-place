/** Zutatenmenge als Text: höchstens zwei Nachkommastellen, keine Nullen am Ende. */
export function formatAmount(value: number, locale: string): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 2 });
}
