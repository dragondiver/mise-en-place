"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

type Meal = {
  id: string;
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  recipe: { id: string; title: string; imageUrl: string | null };
};

export function MealSlot({
  mealType,
  meal,
  onAdd,
  onRemove,
}: {
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  meal?: Meal;
  onAdd: () => void;
  onRemove: (id: string) => void;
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
          className="absolute top-0 right-0 flex items-center justify-center w-11 h-11 opacity-100 [@media(pointer:fine)]:opacity-0 [@media(pointer:fine)]:group-hover:opacity-100 text-stone-300 hover:text-red-500 transition-all touch-manipulation"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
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
