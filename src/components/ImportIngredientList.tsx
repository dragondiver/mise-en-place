"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatAmount } from "@/lib/format-amount";
import { toUnit } from "@/lib/units";
import { useUnitLabel } from "@/lib/use-unit-label";
import { gapsOf, needsAmount, textHasUnit, type PreviewIngredient } from "@/lib/import-ingredients";
import type { ScrapedRecipe } from "@/lib/recipe-scraper";

/**
 * The ingredients of an imported recipe (#408). One without a name, or with an
 * amount that can be read in more than one way, is filled in here or left out.
 */
export function ImportIngredientList({
  recipe,
  idPrefix,
  onPatch,
  named,
  disabled,
}: {
  recipe: ScrapedRecipe;
  idPrefix: string;
  onPatch: (gap: number, patch: { name?: string; amountInput?: string; omitted?: boolean }) => void;
  /** Adds the recipe title to a control's name when several recipes are shown. */
  named: (label: string) => string;
  /** While the recipe is being translated. */
  disabled: boolean;
}) {
  const t = useTranslations("recipe");
  const unitLabel = useUnitLabel();
  const locale = useLocale();

  const quantity = (i: PreviewIngredient) => {
    const unit = i.unit ? toUnit(i.unit) : undefined;
    // An unclear amount is shown as it arrived.
    const amount = i.amountText ?? (i.amount === undefined ? "" : formatAmount(i.amount, locale));
    const said = i.amountText !== undefined && i.unit !== undefined && textHasUnit(i.amountText, i.unit);
    return [amount, said ? "" : unit ? unitLabel(unit, i.amountText ?? i.amount) : (i.unit ?? "")].filter(Boolean).join(" ");
  };

  const gaps = gapsOf(recipe);
  // The component is named where the flat list cannot say which entry is meant.
  const componentOf = new Map(
    gaps.filter((g) => g.componentOnly || g.ambiguous || g.adopted).map((g) => [g.gap, g.componentName])
  );
  const rows: PreviewIngredient[] = [...recipe.ingredients, ...gaps.filter((g) => g.componentOnly)];

  return (
    <ul aria-label={t("ingredients")} className="border-t border-stone-100 divide-y divide-stone-100 text-sm">
      {rows.map((i, n) => {
        const gap = i.gap;
        const componentName = gap === undefined ? undefined : componentOf.get(gap);
        const inputId = `${idPrefix}-gap-${gap}`;
        const amountId = `${idPrefix}-amount-${gap}`;
        const quantityId = `${idPrefix}-quantity-${n}`;
        const missing = gap !== undefined && !i.omitted && !i.name.trim();
        const unclear = gap !== undefined && !i.omitted && needsAmount(i);
        const unit = i.unit ? toUnit(i.unit) : undefined;
        const field = (open: boolean) =>
          `min-h-11 scroll-mb-24 rounded-lg border px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50 ${
            open ? "border-amber-500 bg-amber-50" : "border-stone-200"
          }`;
        return (
          <li key={n} className="flex items-baseline gap-3 py-1.5">
            <span id={quantityId} className="w-20 flex-shrink-0 break-words text-right tabular-nums text-stone-500">
              {quantity(i)}
            </span>
            {gap === undefined ? (
              <span className="min-w-0 break-words text-stone-800">{i.name}</span>
            ) : i.omitted ? (
              <>
                <span className="flex-1 min-w-0 break-words text-stone-500">
                  {i.name.trim() ? <s>{i.name}</s> : null} {t("importIngredientOmitted")}
                  {componentName && (
                    <span className="block text-xs">{t("importIngredientInComponent", { name: componentName })}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onPatch(gap, { omitted: false })}
                  disabled={disabled}
                  aria-label={named(t("importIngredientRestoreLabel", { number: n + 1 }))}
                  className="flex-shrink-0 self-center min-h-11 px-2 text-xs font-medium text-amber-700 hover:text-amber-800 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                >
                  {t("importIngredientRestore")}
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 min-w-0">
                  {i.askName ? (
                    <input
                      id={inputId}
                      value={i.name}
                      onChange={(e) => onPatch(gap, { name: e.target.value })}
                      disabled={disabled}
                      aria-label={named(t("importIngredientNameLabel", { number: n + 1 }))}
                      aria-invalid={missing}
                      aria-describedby={`${quantityId}${missing ? ` ${inputId}-hint` : ""}${i.adopted ? ` ${inputId}-from` : ""}`}
                      placeholder={t("ingredientName")}
                      maxLength={300}
                      className={`w-full ${field(missing)}`}
                    />
                  ) : (
                    <span className="block break-words text-stone-800">{i.name}</span>
                  )}
                  {missing && (
                    <span id={`${inputId}-hint`} className="block mt-1 text-xs text-amber-800">
                      {t("importIngredientNameMissing")}
                    </span>
                  )}
                  {i.adopted && componentName && (
                    <span id={`${inputId}-from`} className="block mt-1 text-xs text-stone-500">
                      {t("importIngredientAdopted", { name: componentName })}
                    </span>
                  )}
                  {i.amountText !== undefined && (
                    <span className="mt-1 flex items-center gap-2">
                      {/* A text field: type="number" would read "1.000" as 1. */}
                      <input
                        id={amountId}
                        inputMode="decimal"
                        value={i.amountInput ?? ""}
                        onChange={(e) => onPatch(gap, { amountInput: e.target.value })}
                        disabled={disabled}
                        aria-label={named(t("importIngredientAmountLabel", { number: n + 1 }))}
                        aria-invalid={unclear}
                        aria-describedby={`${quantityId}${unclear ? ` ${amountId}-hint` : ""}`}
                        placeholder={t("ingredientAmount")}
                        className={`w-24 ${field(unclear)}`}
                      />
                      <span className="text-stone-500">{unit ? unitLabel(unit, i.amount ?? i.amountText) : i.unit}</span>
                    </span>
                  )}
                  {unclear && (
                    <span id={`${amountId}-hint`} className="block mt-1 text-xs text-amber-800">
                      {t("importIngredientAmountUnclear")}
                    </span>
                  )}
                  {componentName && !i.adopted && (
                    <span className="block mt-1 text-xs text-stone-500">{t("importIngredientInComponent", { name: componentName })}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onPatch(gap, { omitted: true })}
                  disabled={disabled}
                  aria-label={named(t("importIngredientOmitLabel", { number: n + 1 }))}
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
