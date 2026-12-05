"use client";

import { useTranslations } from "next-intl";
import { categoryLabel, type CategoryTranslator } from "@/lib/category-label";

/** Hook: Kategorie-Schlüssel (deutsch) -> Anzeigename in der aktuellen Sprache. */
export function useCategoryLabel(): (category: string) => string {
  const t = useTranslations("categories") as unknown as CategoryTranslator;
  return (category) => categoryLabel(category, t);
}
