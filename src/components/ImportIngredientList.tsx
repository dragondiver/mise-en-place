"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatAmount } from "@/lib/format-amount";
import { toUnit } from "@/lib/units";
import { gapsOf, type PreviewIngredient } from "@/lib/import-ingredients";
import type { ScrapedRecipe } from "@/lib/recipe-scraper";

/**
 * The ingredients of an imported recipe (#408). One without a name can be
 * named here or left out.
 */
export function ImportIngredientList({
  recipe,
  idPrefix,
  onPatch,
}: {
  recipe: ScrapedRecipe;
  idPrefix: string;
  onPatch: (gap: number, patch: { name?: string; omitted?: boolean }) => void;
}) {
  const t = useTranslations("recipe");
  const tUnits = useTranslations("units");
  const locale = useLocale();

  const quantity = (i: PreviewIngredient) => {
    const unit = i.unit ? toUnit(i.unit) : undefined;
    const amount = typeof i.amount === "number" ? formatAmount(i.amount, locale) : "";
    return [amount, unit ? tUnits(unit) : (i.unit ?? "")].filter(Boolean).join(" ");
  };

  const rows: Array<PreviewIngredient & { componentName?: string }> = [
    ...recipe.ingredients,
    ...gapsOf(recipe).filter((g) => g.componentName !== undefined),
  ];

  return (
    <ul aria-label={t("ingredients")} className="border-t border-stone-100 divide-y divide-stone-100 text-sm">
      {rows.map((i, n) => {
        const gap = i.gap;
        const inputId = `${idPrefix}-gap-${gap}`;
        const missing = gap !== undefined && !i.omitted && !i.name.trim();
        return (
          <li key={n} className="flex items-baseline gap-3 py-1.5">
            <span id={`${idPrefix}-quantity-${n}`} className="w-20 flex-shrink-0 text-right tabular-nums text-stone-500">
              {quantity(i)}
            </span>
            {gap === undefined ? (
              <span className="min-w-0 break-words text-stone-800">{i.name}</span>
            ) : i.omitted ? (
              <>
                <span className="flex-1 min-w-0 break-words text-stone-500">
                  {i.name.trim() ? <s>{i.name}</s> : null} {t("importIngredientOmitted")}
                </span>
                <button
                  type="button"
                  onClick={() => onPatch(gap, { omitted: false })}
                  aria-label={t("importIngredientRestoreLabel", { number: n + 1 })}
                  className="flex-shrink-0 self-center min-h-11 px-2 text-xs font-medium text-amber-700 hover:text-amber-800 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                >
                  {t("importIngredientRestore")}
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 min-w-0">
                  <input
                    id={inputId}
                    value={i.name}
                    onChange={(e) => onPatch(gap, { name: e.target.value })}
                    aria-label={t("importIngredientNameLabel", { number: n + 1 })}
                    aria-invalid={missing}
                    aria-describedby={`${idPrefix}-quantity-${n}${missing ? ` ${inputId}-hint` : ""}`}
                    placeholder={t("ingredientName")}
                    maxLength={300}
                    className={`w-full min-h-11 rounded-lg border px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                      missing ? "border-amber-500 bg-amber-50" : "border-stone-200"
                    }`}
                  />
                  {missing && (
                    <span id={`${inputId}-hint`} className="block mt-1 text-xs text-amber-800">
                      {t("importIngredientNameMissing")}
                    </span>
                  )}
                  {i.componentName && (
                    <span className="block mt-1 text-xs text-stone-500">{t("importIngredientInComponent", { name: i.componentName })}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onPatch(gap, { omitted: true })}
                  aria-label={t("importIngredientOmitLabel", { number: n + 1 })}
                  className="flex-shrink-0 self-start min-h-11 px-2 text-xs font-medium text-stone-500 hover:text-stone-800 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                >
                  {t("importIngredientOmit")}
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
