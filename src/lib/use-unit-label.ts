"use client";

import { useTranslations } from "next-intl";
import { unitLabel, type UnitTranslator } from "@/lib/unit-label";

/** Hook: unit key and the amount beside it -> label in the current language. */
export function useUnitLabel(): (unit: string, amount: number | string | null | undefined) => string {
  const one = useTranslations("units") as unknown as UnitTranslator;
  const many = useTranslations("unitsPlural") as unknown as UnitTranslator;
  return (unit, amount) => unitLabel(unit, amount, one, many);
}
