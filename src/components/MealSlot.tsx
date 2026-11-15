"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MealType } from "@/lib/meal-types";
import { MEAL_SERVINGS_MAX } from "@/lib/validators";

type Meal = {
  id: string;
  mealType: MealType;
  servings: number;
  recipe: { id: string; title: string; imageUrl: string | null };
};

// Same bounds as the stepper is meant for: a household meal, not catering.
const MIN_SERVINGS = 1;

export function MealSlot({
  mealType,
  meal,
  onAdd,
  onRemove,
  onServingsChange,
}: {
  mealType: MealType;
  meal?: Meal;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onServingsChange: (id: string, servings: number) => void;
}) {
  const t = useTranslations("calendar");

  return (
    <div className={`group relative rounded-lg px-2.5 py-2 min-h-[52px] flex flex-col justify-between transition-colors ${
      meal
        ? "bg-stone-50 hover:bg-stone-100"
        : "border border-dashed border-stone-200 hover:border-stone-300 hover:bg-stone-50/50"
    }`}>
      {meal && (
        <button
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onRemove(meal.id); }}
          aria-label="Entfernen"
          className="absolute top-0 right-0 flex items-center justify-center w-9 h-9 text-stone-400 hover:text-red-500 transition-colors touch-manipulation"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      )}
      <div>
        <span className="text-[10px] uppercase tracking-wide font-medium text-stone-400">{t(mealType)}</span>
      </div>
      {meal ? (
        <Link
          href={`/recipes/${meal.recipe.id}`}
          className="text-[12px] font-medium text-stone-900 leading-tight mt-1 line-clamp-2 hover:text-amber-800 transition-colors pr-10"
        >
          {meal.recipe.title}
        </Link>
      ) : null}
      {meal ? (
        <div
          className="flex items-center gap-0.5 mt-1 -ml-1 text-stone-500"
          title={t("servings")}
        >
          <button
            type="button"
            onClick={() => onServingsChange(meal.id, Math.min(meal.servings - 1, MEAL_SERVINGS_MAX))}
            disabled={meal.servings <= MIN_SERVINGS}
            aria-label={t("fewerServings")}
            className="w-6 h-6 rounded-full flex items-center justify-center text-sm leading-none hover:bg-stone-200 hover:text-stone-900 disabled:opacity-30 disabled:hover:bg-transparent transition-colors touch-manipulation"
          >
            −
          </button>
          <span
            className="min-w-[1.25rem] text-center text-[11px] font-semibold tabular-nums text-stone-700"
            aria-label={`${meal.servings} ${t("servings")}`}
          >
            {meal.servings}
          </span>
          <button
            type="button"
            onClick={() => onServingsChange(meal.id, meal.servings + 1)}
            disabled={meal.servings >= MEAL_SERVINGS_MAX}
            aria-label={t("moreServings")}
            className="w-6 h-6 rounded-full flex items-center justify-center text-sm leading-none hover:bg-stone-200 hover:text-stone-900 disabled:opacity-30 disabled:hover:bg-transparent transition-colors touch-manipulation"
          >
            +
          </button>
        </div>
      ) : (
        <button
          onClick={onAdd}
          aria-label={`${t(mealType)} hinzufügen`}
          className="absolute inset-0 flex items-end justify-start px-2.5 pb-2 text-stone-300 hover:text-indigo-600 text-base leading-none transition-colors touch-manipulation"
        >
          +
        </button>
      )}
    </div>
  );
}
