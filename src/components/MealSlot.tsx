"use client";

import Image from "next/image";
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
  readOnly = false,
}: {
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  meal?: Meal;
  onAdd: () => void;
  onRemove: (id: string) => void;
  readOnly?: boolean;
}) {
  const t = useTranslations("calendar");

  return (
    <div className={`border rounded-lg p-2 min-h-[64px] overflow-hidden ${readOnly ? "bg-stone-50 border-stone-100" : ""}`}>
      <p className="text-xs text-stone-400 mb-1 truncate">{t(mealType)}</p>
      {meal ? (
        <div className="flex items-start gap-1 justify-between">
          <Link href={`/recipes/${meal.recipe.id}`} className="flex items-center gap-1.5 min-w-0 hover:text-stone-900 transition-colors">
            {meal.recipe.imageUrl ? (
              <div className="relative w-6 h-6 flex-shrink-0">
                <Image src={meal.recipe.imageUrl} alt="" fill className="rounded object-cover" />
              </div>
            ) : (
              <div className="w-6 h-6 rounded bg-stone-100 flex-shrink-0" />
            )}
            <span className={`text-xs font-medium truncate leading-tight ${readOnly ? "text-stone-400" : ""}`}>{meal.recipe.title}</span>
          </Link>
          {!readOnly && (
            <button
              onClick={() => onRemove(meal.id)}
              aria-label="Remove meal"
              className="text-stone-300 hover:text-red-500 text-xs flex-shrink-0 ml-0.5 mt-0.5"
            >
              ✕
            </button>
          )}
        </div>
      ) : !readOnly ? (
        <button
          onClick={onAdd}
          aria-label={`Add ${mealType}`}
          className="text-sm text-stone-300 hover:text-amber-500 w-full text-center transition-colors"
        >
          +
        </button>
      ) : null}
    </div>
  );
}
