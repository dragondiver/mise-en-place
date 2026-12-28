import de from "../../../messages/de.json";
import { unitLabel, type UnitTranslator } from "@/lib/unit-label";

function translator(labels: Record<string, string>): UnitTranslator {
  return Object.assign((key: string) => labels[key], { has: (key: string) => Object.hasOwn(labels, key) });
}

const one = translator(de.units);
const many = translator(de.unitsPlural);

/**
 * The unit in the connector's German text: "Zweig"/"Zweige" for the units with
 * a plural, the key itself for all others, as before.
 */
export function connectorUnit(unit: string, amount: number): string {
  // Amount 0 is "no amount": the bare unit, not a plural.
  return many.has(unit) ? unitLabel(unit, amount || null, one, many) : unit;
}
