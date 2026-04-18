"use client";

import { useTranslations } from "next-intl";

type Meal = {
  id: string;
  mealType: string;
  recipe: { id: string; title: string; imageUrl: string | null };
};

export function MealSlot({
  mealType,
  meal,
  onAdd,
  onRemove,
}: {
  mealType: string;
  meal?: Meal;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations("calendar");

  return (
    <div className="border rounded-lg p-2 min-h-[60px]">
      <p className="text-xs text-gray-400 mb-1">{t(mealType as "breakfast" | "lunch" | "dinner" | "snack")}</p>
      {meal ? (
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-medium truncate">{meal.recipe.title}</span>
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
