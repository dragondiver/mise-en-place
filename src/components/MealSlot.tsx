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
}: {
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  meal?: Meal;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations("calendar");

  return (
    <div className="border rounded-lg p-1.5 min-h-[52px] overflow-hidden">
      <p className="text-[10px] text-stone-400 mb-0.5 truncate">{t(mealType)}</p>
      {meal ? (
        <div className="flex items-center gap-1 justify-between">
          <Link href={`/recipes/${meal.recipe.id}`} className="flex items-center gap-1 min-w-0 hover:text-indigo-600 transition-colors">
            {meal.recipe.imageUrl ? (
              <div className="relative w-5 h-5 flex-shrink-0">
                <Image src={meal.recipe.imageUrl} alt="" fill className="rounded object-cover" />
              </div>
            ) : (
              <span className="text-xs flex-shrink-0">🍽️</span>
            )}
            <span className="text-[10px] font-medium truncate">{meal.recipe.title}</span>
          </Link>
          <button
            onClick={() => onRemove(meal.id)}
            aria-label="Remove meal"
            className="text-stone-300 hover:text-red-500 text-xs flex-shrink-0"
          >
            ✕
          </button>
        </div>
      ) : (
        <button
          onClick={onAdd}
          aria-label={`Add ${mealType}`}
          className="text-xs text-stone-400 hover:text-indigo-600 w-full text-center"
        >
          +
        </button>
      )}
    </div>
  );
}
