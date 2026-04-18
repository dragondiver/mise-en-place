"use client";

import Image from "next/image";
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
    <div className="border rounded-lg p-2 min-h-[60px]">
      <p className="text-xs text-gray-400 mb-1">{t(mealType)}</p>
      {meal ? (
        <div className="flex items-center gap-1 justify-between">
          <div className="flex items-center gap-1 min-w-0">
            {meal.recipe.imageUrl ? (
              <div className="relative w-6 h-6 flex-shrink-0">
                <Image src={meal.recipe.imageUrl} alt="" fill className="rounded object-cover" />
              </div>
            ) : (
              <span className="text-sm flex-shrink-0">🍽️</span>
            )}
            <span className="text-xs font-medium truncate">{meal.recipe.title}</span>
          </div>
          <button
            onClick={() => onRemove(meal.id)}
            aria-label="Remove meal"
            className="text-gray-300 hover:text-red-500 text-xs flex-shrink-0"
          >
            ✕
          </button>
        </div>
      ) : (
        <button
          onClick={onAdd}
          aria-label={`Add ${mealType}`}
          className="text-xs text-gray-400 hover:text-indigo-600 w-full text-center"
        >
          +
        </button>
      )}
    </div>
  );
}
